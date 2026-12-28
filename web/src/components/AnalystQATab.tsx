import { MessageSquare, Send, ShieldCheck, ShieldOff } from 'lucide-react';
import { useState } from 'react';
import { answerQuestion } from '../engine/qaAgent';
import type { QAResponse, RunResult } from '../engine/types';

interface AnalystQATabProps {
  result: RunResult;
  onOpenFrame: (frameId: number) => void;
}

const SUGGESTIONS = [
  'What objects were in the video?',
  'How many times did the blue Ford F150 enter?',
  'What happened near the main gate at midnight?',
  'What happened that was not alerted?',
  'Were there any drone safety or battery issues?',
  'Was there a helicopter landing on the roof?',
];

export function AnalystQATab({ result, onOpenFrame }: AnalystQATabProps) {
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<Array<{ role: 'user' | 'assistant'; text: string; qa?: QAResponse }>>([
    {
      role: 'assistant',
      text: `Ready. I have indexed ${result.analyses.length} frames, ${result.tracks.length} unique entity track(s), and ${result.alerts.length} alert(s). Every answer cites exact Frame IDs and abstains when evidence is absent.`,
    },
  ]);

  const ask = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    const qa = answerQuestion(trimmed, result.analyses, result.tracks, result.alerts, result.indexed);
    setMessages((prev) => [
      ...prev,
      { role: 'user', text: trimmed },
      { role: 'assistant', text: qa.answer, qa },
    ]);
    setInput('');
  };

  return (
    <div className="panel-card">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">
            <MessageSquare size={16} aria-hidden="true" />
            <span>Grounded Follow-Up Analyst Q&amp;A</span>
          </h2>
          <p className="panel-subtitle">
            Strict evidence grounding: cites clickable Frame/Alert IDs and refuses to hallucinate unseen objects (try the helicopter prompt!)
          </p>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
        {SUGGESTIONS.map((s) => (
          <button key={s} type="button" className="chip btn" onClick={() => ask(s)}>
            {s}
          </button>
        ))}
      </div>

      <div className="chat-log" role="log" aria-live="polite" aria-label="Analyst conversation log">
        {messages.map((m, idx) => (
          <div key={idx} className={`chat-bubble ${m.role}`}>
            <div>{m.text}</div>
            {m.qa && (
              <div style={{ marginTop: 9, paddingTop: 8, borderTop: '1px solid var(--border-subtle)', fontSize: '0.75rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                  <span className={`sev-badge ${m.qa.confidence === 'abstained' ? 'sev-MEDIUM' : 'sev-OK'}`}>
                    {m.qa.confidence === 'abstained' ? (
                      <ShieldOff size={12} aria-hidden="true" />
                    ) : (
                      <ShieldCheck size={12} aria-hidden="true" />
                    )}
                    <span>{m.qa.confidence.toUpperCase()}</span>
                  </span>
                  <span className="muted">{m.qa.reasoning_note}</span>
                </div>
                {m.qa.citations.length > 0 && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span className="muted">Sources:</span>
                    {m.qa.citations.map((c, ci) => (
                      <button key={ci} type="button" className="cite-btn" onClick={() => onOpenFrame(c.frame_id)}>
                        {c.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
        style={{ display: 'flex', gap: 8 }}
      >
        <input
          type="text"
          className="input-text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about objects, repeat visits, midnight alerts, suppressed false positives..."
          aria-label="Follow-up question for drone security analyst"
        />
        <button type="submit" className="icon-btn primary">
          <Send size={14} aria-hidden="true" />
          <span>Ask</span>
        </button>
      </form>
    </div>
  );
}
