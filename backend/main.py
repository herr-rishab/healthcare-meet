from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect, Depends
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from typing import Optional, List
from datetime import datetime, timedelta
import asyncpg
import redis.asyncio as redis
import os
from livekit import api, rtc
import anthropic
import json
import uuid

app = FastAPI(title="Healthcare Meet API")

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # In production, specify your domain
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Environment
DATABASE_URL = os.getenv("DATABASE_URL", "").replace("***", os.getenv("POSTGRES_PASSWORD", ""))
REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379")
LIVEKIT_URL = os.getenv("LIVEKIT_URL", "http://localhost:7880")
LIVEKIT_API_KEY = os.getenv("LIVEKIT_API_KEY")
LIVEKIT_API_SECRET = os.getenv("LIVEKIT_API_SECRET")
KIRO_GATEWAY_URL = os.getenv("KIRO_GATEWAY_URL", "http://127.0.0.1:8000")

# Database pool
db_pool: Optional[asyncpg.Pool] = None
redis_client: Optional[redis.Redis] = None

@app.on_event("startup")
async def startup():
    global db_pool, redis_client
    db_pool = await asyncpg.create_pool(DATABASE_URL, min_size=2, max_size=10)
    redis_client = await redis.from_url(REDIS_URL, decode_responses=True)
    print("✅ Database and Redis connected")

@app.on_event("shutdown")
async def shutdown():
    if db_pool:
        await db_pool.close()
    if redis_client:
        await redis_client.close()

# Models
class CreateMeetingRequest(BaseModel):
    title: str
    host_email: str
    scheduled_at: Optional[datetime] = None

class JoinMeetingRequest(BaseModel):
    meeting_id: str
    user_email: str
    user_name: str

class TranscriptSegment(BaseModel):
    speaker: str
    content: str
    timestamp_ms: int

# Routes
@app.get("/")
async def root():
    return {"status": "Healthcare Meet API", "version": "1.0.0"}

@app.post("/api/meetings")
async def create_meeting(req: CreateMeetingRequest):
    """Create a new meeting room"""
    async with db_pool.acquire() as conn:
        # Get or create host user
        host = await conn.fetchrow(
            "SELECT id FROM users WHERE email = $1", req.host_email
        )
        if not host:
            # Auto-create user
            host = await conn.fetchrow(
                "INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id",
                req.host_email, req.host_email.split('@')[0]
            )
        
        # Generate unique room code
        room_code = f"meet_{uuid.uuid4().hex[:12]}"
        
        # Insert meeting
        meeting = await conn.fetchrow(
            """
            INSERT INTO meetings (room_code, title, host_id, host_email, scheduled_at, status)
            VALUES ($1, $2, $3, $4, $5, 'scheduled')
            RETURNING id, room_code, title, scheduled_at, status, created_at
            """,
            room_code, req.title, host["id"], req.host_email, req.scheduled_at
        )
        
        return {
            "meeting_id": str(meeting["id"]),
            "room_code": meeting["room_code"],
            "title": meeting["title"],
            "scheduled_at": meeting["scheduled_at"].isoformat() if meeting["scheduled_at"] else None,
            "status": meeting["status"],
            "join_url": f"https://meet.rishabaggarwal.dev/room/{meeting['room_code']}"
        }

@app.post("/api/meetings/{meeting_id}/join")
async def join_meeting(meeting_id: str, req: JoinMeetingRequest):
    """Generate LiveKit access token for joining"""
    async with db_pool.acquire() as conn:
        # Get meeting
        meeting = await conn.fetchrow(
            "SELECT room_name, status FROM meetings WHERE id = $1", uuid.UUID(meeting_id)
        )
        if not meeting:
            raise HTTPException(404, "Meeting not found")
        
        # Get or create user
        user = await conn.fetchrow(
            "SELECT id, role FROM users WHERE email = $1", req.user_email
        )
        if not user:
            # Auto-create patient user
            user = await conn.fetchrow(
                """
                INSERT INTO users (email, name, role)
                VALUES ($1, $2, 'patient')
                RETURNING id, role
                """,
                req.user_email, req.user_name
            )
        
        # Add participant
        await conn.execute(
            """
            INSERT INTO participants (meeting_id, user_id, role, joined_at)
            VALUES ($1, $2, $3, NOW())
            """,
            uuid.UUID(meeting_id), user["id"], user["role"]
        )
        
        # Update meeting status
        await conn.execute(
            "UPDATE meetings SET status = 'in_progress', started_at = NOW() WHERE id = $1 AND status = 'scheduled'",
            uuid.UUID(meeting_id)
        )
    
    # Generate LiveKit token
    token = api.AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET)
    token.with_identity(req.user_email)
    token.with_name(req.user_name)
    token.with_grants(api.VideoGrants(
        room_join=True,
        room=meeting["room_name"],
        can_publish=True,
        can_subscribe=True,
    ))
    
    return {
        "token": token.to_jwt(),
        "url": LIVEKIT_URL.replace("http://", "ws://").replace("https://", "wss://")
    }

@app.post("/api/meetings/{meeting_id}/transcript")
async def save_transcript(meeting_id: str, segment: TranscriptSegment):
    """Save transcript segment"""
    async with db_pool.acquire() as conn:
        await conn.execute(
            """
            INSERT INTO transcripts (meeting_id, speaker_name, content, timestamp_ms)
            VALUES ($1, $2, $3, $4)
            """,
            uuid.UUID(meeting_id), segment.speaker, segment.content, segment.timestamp_ms
        )
    return {"status": "saved"}

@app.post("/api/meetings/{meeting_id}/end")
async def end_meeting(meeting_id: str):
    """End meeting and generate AI summary"""
    async with db_pool.acquire() as conn:
        # Get all transcripts
        transcripts = await conn.fetch(
            """
            SELECT speaker_name, content, timestamp_ms
            FROM transcripts
            WHERE meeting_id = $1
            ORDER BY timestamp_ms ASC
            """,
            uuid.UUID(meeting_id)
        )
        
        if not transcripts:
            raise HTTPException(400, "No transcript available")
        
        # Build transcript text
        transcript_text = "\n".join([
            f"[{t['timestamp_ms']}ms] {t['speaker_name']}: {t['content']}"
            for t in transcripts
        ])
        
        # Call Claude via Kiro Gateway for summarization
        import httpx
        async with httpx.AsyncClient(timeout=120.0) as client:
            response = await client.post(
                f"{KIRO_GATEWAY_URL}/v1/chat/completions",
                json={
                    "model": "anthropic/claude-opus-4-5",
                    "messages": [
                        {
                            "role": "user",
                            "content": f"""Analyze this medical consultation transcript and provide:

1. A concise summary (2-3 paragraphs)
2. Key decisions made
3. Action items with owners and deadlines
4. Next steps

Transcript:
{transcript_text}

Return JSON with keys: summary, key_decisions (array), action_items (array with task/owner/deadline/priority), next_steps (array)"""
                        }
                    ],
                    "temperature": 0.3
                },
                headers={"Content-Type": "application/json"}
            )
            
            result = response.json()
            content = result["choices"][0]["message"]["content"]
            
            # Parse JSON from response
            try:
                summary_data = json.loads(content)
            except:
                # If not valid JSON, wrap in summary field
                summary_data = {"summary": content, "key_decisions": [], "action_items": [], "next_steps": []}
        
        # Save summary
        await conn.execute(
            """
            INSERT INTO summaries (meeting_id, summary, key_decisions, action_items, next_steps)
            VALUES ($1, $2, $3, $4, $5)
            """,
            uuid.UUID(meeting_id),
            summary_data.get("summary", ""),
            json.dumps(summary_data.get("key_decisions", [])),
            json.dumps(summary_data.get("action_items", [])),
            json.dumps(summary_data.get("next_steps", []))
        )
        
        # Update meeting status
        await conn.execute(
            "UPDATE meetings SET status = 'completed', ended_at = NOW() WHERE id = $1",
            uuid.UUID(meeting_id)
        )
        
        return summary_data

@app.get("/api/meetings/{meeting_id}/summary")
async def get_summary(meeting_id: str):
    """Get meeting summary"""
    async with db_pool.acquire() as conn:
        summary = await conn.fetchrow(
            """
            SELECT summary, key_decisions, action_items, next_steps, generated_at
            FROM summaries
            WHERE meeting_id = $1
            ORDER BY generated_at DESC
            LIMIT 1
            """,
            uuid.UUID(meeting_id)
        )
        
        if not summary:
            raise HTTPException(404, "Summary not found")
        
        return {
            "summary": summary["summary"],
            "key_decisions": json.loads(summary["key_decisions"]),
            "action_items": json.loads(summary["action_items"]),
            "next_steps": json.loads(summary["next_steps"]),
            "generated_at": summary["generated_at"].isoformat()
        }

@app.get("/api/meetings/{meeting_id}/transcript")
async def get_transcript(meeting_id: str):
    """Get full meeting transcript"""
    async with db_pool.acquire() as conn:
        transcripts = await conn.fetch(
            """
            SELECT speaker_name, speaker_role, content, timestamp_ms, created_at
            FROM transcripts
            WHERE meeting_id = $1
            ORDER BY timestamp_ms ASC
            """,
            uuid.UUID(meeting_id)
        )
        
        return {
            "transcripts": [
                {
                    "speaker": t["speaker_name"],
                    "role": t["speaker_role"],
                    "content": t["content"],
                    "timestamp_ms": t["timestamp_ms"]
                }
                for t in transcripts
            ]
        }

@app.websocket("/ws/meetings/{meeting_id}/live")
async def websocket_endpoint(websocket: WebSocket, meeting_id: str):
    """WebSocket for real-time transcript updates"""
    await websocket.accept()
    try:
        while True:
            data = await websocket.receive_text()
            # Broadcast to all connected clients via Redis pub/sub
            await redis_client.publish(f"meeting:{meeting_id}:transcript", data)
    except WebSocketDisconnect:
        pass

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8080)
