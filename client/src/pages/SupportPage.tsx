import { useState, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useSound } from '../context/SoundContext';
import { useAuthStore } from '../stores/authStore';
import styles from './SupportPage.module.css';

interface ChatMessage {
  id: string;
  role: 'user' | 'ai';
  text: string;
  timestamp: Date;
}

import { supportApi } from '../services/api';

export default function SupportPage() {
  const { t } = useTranslation();
  const { playSound } = useSound();
  const user = useAuthStore((s) => s.user);

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'ai',
      text: `Hi${user?.name ? ' ' + user.name : ''}! 👋 I'm PPPM's AI assistant. How can I help you today?`,
      timestamp: new Date(),
    },
  ]);
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [hasEscalationPrompt, setHasEscalationPrompt] = useState(false);
  const [escalationStatus, setEscalationStatus] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isTyping]);

  const handleSend = async () => {
    if (!input.trim()) return;
    playSound('button');

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: input.trim(),
      timestamp: new Date(),
    };

    setMessages(prev => [...prev, userMsg]);
    setInput('');
    setIsTyping(true);

    const historyToSend = messages.slice(1).map(m => ({ role: m.role, text: m.text }));
    
    try {
      const res = await supportApi.chat(userMsg.text, historyToSend);
      if (res.success) {
        playSound('memory_ready');
        setMessages(prev => [...prev, {
          id: `ai-${Date.now()}`,
          role: 'ai',
          text: res.data.response,
          timestamp: new Date(),
        }]);

        if (res.data.escalated || (res.data as any).shouldAutoEscalate || false) {
          setHasEscalationPrompt(true);
        }
      } else {
        throw new Error('API Error');
      }
    } catch {
      playSound('memory_ready');
      setMessages(prev => [...prev, {
        id: `ai-${Date.now()}`,
        role: 'ai',
        text: "I'm having trouble connecting right now. Let me pass you to a human agent.",
        timestamp: new Date(),
      }]);
      setHasEscalationPrompt(true);
    } finally {
      setIsTyping(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const quickPrompts = [
    { label: '📦 How to create a capsule?', query: 'How do I create a memory capsule?' },
    { label: '🔑 Change my password', query: 'How do I change my password?' },
    { label: '🔔 Set up reminders', query: 'How do I set up reminders?' },
    { label: '⚡ What is Boost?', query: 'What does Need Boost Now do?' },
  ];

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <h1 className={styles.title}>💬 {t('nav.support') || 'Help & Support'}</h1>
        <p className={styles.subtitle}>Ask our AI assistant anything about PPPM</p>
      </div>

      {/* Quick Prompts */}
      <div className={styles.quickPrompts}>
        {quickPrompts.map((qp) => (
          <button
            key={qp.label}
            className={styles.quickBtn}
            onClick={() => { playSound('click'); setInput(qp.query); }}
          >
            {qp.label}
          </button>
        ))}
      </div>

      {/* Chat Area */}
      <div className={styles.chatArea}>
        <div className={styles.messageList}>
          {messages.map((msg) => (
            <div key={msg.id} className={`${styles.message} ${msg.role === 'user' ? styles.messageUser : styles.messageAi}`}>
              <div className={styles.messageAvatar}>
                {msg.role === 'ai' ? '🤖' : (user?.name?.[0]?.toUpperCase() || '👤')}
              </div>
              <div className={styles.messageBubble}>
                <div className={styles.messageText} dangerouslySetInnerHTML={{
                  __html: msg.text
                    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
                    .replace(/\n/g, '<br/>')
                    .replace(/• /g, '&bull; ')
                }} />
                <span className={styles.messageTime}>
                  {msg.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            </div>
          ))}

          {/* Escalation Prompt */}
          {hasEscalationPrompt && !escalationStatus && !isTyping && (
            <div className={`${styles.message} ${styles.messageAi}`}>
              <div className={styles.messageAvatar}>🤖</div>
              <div className={styles.messageBubble}>
                <div className={styles.messageText}>
                  It seems I might not have fully resolved your issue. Would you like me to escalate this to a human support agent?
                </div>
                <div className={styles.escalationActions} style={{ marginTop: '10px', display: 'flex', gap: '8px' }}>
                  <button className="btn btn-warm btn-sm" onClick={async () => {
                    const res = await supportApi.escalate("User requested human agent", messages.map(m => ({role: m.role, text: m.text})));
                    setEscalationStatus(res.success ? "Ticket created! An agent will email you." : "Failed to create ticket.");
                    setHasEscalationPrompt(false);
                  }}>
                    Yes, talk to human
                  </button>
                  <button className="btn btn-ghost btn-sm" onClick={() => setHasEscalationPrompt(false)}>
                    No, I'm good
                  </button>
                </div>
              </div>
            </div>
          )}

          {escalationStatus && !isTyping && (
            <div className={`${styles.message} ${styles.messageAi}`}>
              <div className={styles.messageAvatar}>💬</div>
              <div className={styles.messageBubble}>
                <div className={styles.messageText}><strong>Update:</strong> {escalationStatus}</div>
              </div>
            </div>
          )}
          {isTyping && (
            <div className={`${styles.message} ${styles.messageAi}`}>
              <div className={styles.messageAvatar}>🤖</div>
              <div className={styles.messageBubble}>
                <div className={styles.typingIndicator}>
                  <span></span><span></span><span></span>
                </div>
              </div>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        {/* Input */}
        <div className={styles.inputArea}>
          <textarea
            className={styles.chatInput}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type your question..."
            rows={1}
            disabled={isTyping}
          />
          <button
            className={styles.sendBtn}
            onClick={handleSend}
            disabled={!input.trim() || isTyping}
          >
            ➤
          </button>
        </div>
      </div>

      {/* Contact Info */}
      <div className={styles.contactInfo}>
        <p>Need human help? Email <a href="mailto:support@pppm.app">support@pppm.app</a></p>
      </div>
    </div>
  );
}
