'use client';

import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { LiveKitRoom, VideoConference, RoomAudioRenderer } from '@livekit/components-react';
import { Clock, Users, X, FileText, Sparkles } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';

export default function RoomPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const roomName = params.room as string;
  
  const email = searchParams.get('email') || '';
  const name = searchParams.get('name') || '';
  
  const [token, setToken] = useState('');
  const [meetingId, setMeetingId] = useState('');
  const [transcripts, setTranscripts] = useState<any[]>([]);
  const [showTranscript, setShowTranscript] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [summary, setSummary] = useState<any>(null);
  const [loadingSummary, setLoadingSummary] = useState(false);

  useEffect(() => {
    const joinMeeting = async () => {
      try {
        // First get meeting ID by room name
        const meetingsRes = await fetch('http://localhost:8080/api/meetings');
        const meetings = await meetingsRes.json();
        // In production, you'd query by room_name properly
        
        // For now, create a new meeting join
        const response = await fetch(`http://localhost:8080/api/meetings/join`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            meeting_id: 'temp-id', // Would be actual meeting ID
            req: {
              meeting_id: 'temp',
              user_email: email,
              user_name: name,
            }
          }),
        });
        
        const data = await response.json();
        setToken(data.token);
      } catch (error) {
        console.error('Failed to join:', error);
      }
    };

    if (email && name) {
      joinMeeting();
    }
  }, [email, name, roomName]);

  const endMeeting = async () => {
    if (!meetingId) return;
    
    setLoadingSummary(true);
    try {
      const response = await fetch(`http://localhost:8080/api/meetings/${meetingId}/end`, {
        method: 'POST',
      });
      const data = await response.json();
      setSummary(data);
      setShowSummary(true);
    } catch (error) {
      console.error('Failed to end meeting:', error);
    } finally {
      setLoadingSummary(false);
    }
  };

  if (!token) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <div className="text-center">
          <div className="w-16 h-16 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-gray-400">Joining meeting...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white">
      <LiveKitRoom
        token={token}
        serverUrl="ws://localhost:7880"
        connect={true}
        video={true}
        audio={true}
      >
        <div className="flex h-screen">
          {/* Main video area */}
          <div className="flex-1 relative">
            <VideoConference />
            <RoomAudioRenderer />
            
            {/* Top bar */}
            <div className="absolute top-0 left-0 right-0 p-4 bg-gradient-to-b from-black/80 to-transparent">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <div className="flex items-center gap-2 px-3 py-2 bg-red-500/20 border border-red-500/30 rounded-lg">
                    <div className="w-2 h-2 bg-red-500 rounded-full animate-pulse"></div>
                    <span className="text-14px text-red-400">Recording</span>
                  </div>
                  
                  <div className="flex items-center gap-2 text-gray-400 text-14px">
                    <Clock className="w-4 h-4" />
                    <span>{formatDistanceToNow(new Date())}</span>
                  </div>
                </div>
                
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setShowTranscript(!showTranscript)}
                    className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-lg text-14px transition-colors flex items-center gap-2"
                  >
                    <FileText className="w-4 h-4" />
                    Transcript
                  </button>
                  
                  <button
                    onClick={endMeeting}
                    disabled={loadingSummary}
                    className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 disabled:bg-zinc-700 rounded-lg text-14px font-medium transition-colors flex items-center gap-2"
                  >
                    <Sparkles className="w-4 h-4" />
                    {loadingSummary ? 'Generating...' : 'End & Summarize'}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Transcript sidebar */}
          {showTranscript && (
            <div className="w-96 bg-zinc-900 border-l border-zinc-800 flex flex-col">
              <div className="p-4 border-b border-zinc-800 flex items-center justify-between">
                <h3 className="text-18px font-semibold">Live Transcript</h3>
                <button
                  onClick={() => setShowTranscript(false)}
                  className="p-2 hover:bg-zinc-800 rounded-lg transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {transcripts.length === 0 ? (
                  <p className="text-gray-500 text-center mt-8">
                    Transcript will appear here once the conversation starts
                  </p>
                ) : (
                  transcripts.map((t, i) => (
                    <div key={i} className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-14px font-medium text-emerald-400">{t.speaker}</span>
                        <span className="text-12px text-gray-500">{new Date(t.timestamp_ms).toLocaleTimeString()}</span>
                      </div>
                      <p className="text-14px text-gray-300">{t.content}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Summary Modal */}
        {showSummary && summary && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-50">
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl max-w-3xl w-full max-h-[80vh] overflow-y-auto">
              <div className="p-6 border-b border-zinc-800 flex items-center justify-between sticky top-0 bg-zinc-900">
                <h2 className="text-22px font-semibold">Meeting Summary</h2>
                <button
                  onClick={() => setShowSummary(false)}
                  className="p-2 hover:bg-zinc-800 rounded-lg transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              
              <div className="p-6 space-y-6">
                <div>
                  <h3 className="text-18px font-semibold mb-3 text-emerald-400">Summary</h3>
                  <p className="text-14px text-gray-300 leading-relaxed">{summary.summary}</p>
                </div>
                
                {summary.action_items && summary.action_items.length > 0 && (
                  <div>
                    <h3 className="text-18px font-semibold mb-3 text-violet-400">Action Items</h3>
                    <div className="space-y-3">
                      {summary.action_items.map((item: any, i: number) => (
                        <div key={i} className="bg-zinc-800 rounded-lg p-4">
                          <div className="flex items-start justify-between mb-2">
                            <p className="text-14px font-medium">{item.task}</p>
                            <span className={`text-12px px-2 py-1 rounded ${
                              item.priority === 'high' ? 'bg-red-500/20 text-red-400' :
                              item.priority === 'medium' ? 'bg-yellow-500/20 text-yellow-400' :
                              'bg-blue-500/20 text-blue-400'
                            }`}>
                              {item.priority}
                            </span>
                          </div>
                          <div className="flex items-center gap-4 text-12px text-gray-400">
                            <span>Owner: {item.owner}</span>
                            {item.deadline && <span>Due: {item.deadline}</span>}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                
                {summary.key_decisions && summary.key_decisions.length > 0 && (
                  <div>
                    <h3 className="text-18px font-semibold mb-3 text-blue-400">Key Decisions</h3>
                    <ul className="space-y-2">
                      {summary.key_decisions.map((decision: string, i: number) => (
                        <li key={i} className="text-14px text-gray-300 pl-4 border-l-2 border-blue-400/50 py-1">
                          {decision}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </LiveKitRoom>
    </div>
  );
}
