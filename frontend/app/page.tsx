'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Video, Shield, Sparkles, Clock } from 'lucide-react';

export default function Home() {
  const router = useRouter();
  const [meetingTitle, setMeetingTitle] = useState('');
  const [hostEmail, setHostEmail] = useState('');
  const [loading, setLoading] = useState(false);

  const createMeeting = async () => {
    if (!meetingTitle || !hostEmail) return;
    
    setLoading(true);
    try {
      const response = await fetch('http://localhost:8080/api/meetings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: meetingTitle,
          host_email: hostEmail,
        }),
      });
      
      const data = await response.json();
      router.push(`/room/${data.room_name}?email=${hostEmail}&name=${hostEmail.split('@')[0]}`);
    } catch (error) {
      console.error('Failed to create meeting:', error);
      alert('Failed to create meeting. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-black text-white">
      {/* Hero Section */}
      <div className="container mx-auto px-4 py-16">
        <div className="max-w-4xl mx-auto text-center">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-emerald-500/10 border border-emerald-500/20 mb-8">
            <Shield className="w-4 h-4 text-emerald-400" />
            <span className="text-14px text-emerald-400">HIPAA Compliant</span>
          </div>
          
          <h1 className="text-5xl md:text-7xl font-bold mb-6 bg-gradient-to-r from-white to-gray-400 bg-clip-text text-transparent">
            Healthcare Meet
          </h1>
          
          <p className="text-22px text-gray-400 mb-12 max-w-2xl mx-auto">
            AI-powered medical consultations with real-time transcription and intelligent summaries
          </p>

          {/* Create Meeting Form */}
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-8 max-w-md mx-auto mb-16">
            <h2 className="text-22px font-semibold mb-6">Start a Consultation</h2>
            
            <input
              type="text"
              placeholder="Meeting title"
              value={meetingTitle}
              onChange={(e) => setMeetingTitle(e.target.value)}
              className="w-full px-4 py-3 bg-zinc-800 border border-zinc-700 rounded-lg text-18px mb-4 focus:outline-none focus:border-emerald-500 transition-colors"
            />
            
            <input
              type="email"
              placeholder="Your email"
              value={hostEmail}
              onChange={(e) => setHostEmail(e.target.value)}
              className="w-full px-4 py-3 bg-zinc-800 border border-zinc-700 rounded-lg text-18px mb-6 focus:outline-none focus:border-emerald-500 transition-colors"
            />
            
            <button
              onClick={createMeeting}
              disabled={loading || !meetingTitle || !hostEmail}
              className="w-full px-6 py-3 bg-emerald-500 hover:bg-emerald-600 disabled:bg-zinc-700 disabled:cursor-not-allowed rounded-lg text-18px font-medium transition-colors"
            >
              {loading ? 'Creating...' : 'Create Meeting'}
            </button>
          </div>

          {/* Features */}
          <div className="grid md:grid-cols-3 gap-6 max-w-4xl mx-auto">
            <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 text-left">
              <Video className="w-8 h-8 text-emerald-400 mb-4" />
              <h3 className="text-18px font-semibold mb-2">HD Video</h3>
              <p className="text-14px text-gray-400">Crystal clear video quality with adaptive bitrate streaming</p>
            </div>
            
            <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 text-left">
              <Sparkles className="w-8 h-8 text-violet-400 mb-4" />
              <h3 className="text-18px font-semibold mb-2">AI Summaries</h3>
              <p className="text-14px text-gray-400">Automatic action items and key decisions extraction</p>
            </div>
            
            <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 text-left">
              <Clock className="w-8 h-8 text-blue-400 mb-4" />
              <h3 className="text-18px font-semibold mb-2">Real-time Transcript</h3>
              <p className="text-14px text-gray-400">Live transcription with speaker diarization</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
