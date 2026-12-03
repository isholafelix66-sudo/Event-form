import React, { useState, useEffect, useRef } from 'react';
import {
  MessageSquare,
  Send,
  Sparkles,
  Phone,
  Mail,
  ExternalLink,
  MapPin,
  Calendar,
  HelpCircle,
  Info,
  ShieldCheck,
  Globe,
  Share2,
  X,
  ChevronRight,
  ArrowDown,
  RefreshCw,
} from 'lucide-react';

import { EventKnowledgeBase, ContactOption } from '../types';
import { dbService } from '../services/db';
import { answerFromKnowledgeBaseUniversal } from '../services/aiHelpDeskEngine';
import { BrandLogo } from './BrandLogo';

interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
  requiresFallback?: boolean;
  fallbackDetails?: {
    message?: string;
    contacts?: ContactOption[];
    contactPhone?: string;
    contactEmail?: string;
    whatsappLink?: string;
    socialLink?: string;
    fallbackLink?: string;
  };
}

interface PublicHelpDeskProps {
  slugOrId: string;
}

export const PublicHelpDesk: React.FC<PublicHelpDeskProps> = ({ slugOrId }) => {
  const [kb, setKb] = useState<EventKnowledgeBase | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState<string>('');
  const [isSending, setIsSending] = useState<boolean>(false);
  const [showInfoModal, setShowInfoModal] = useState<boolean>(false);
  const [showScrollBottomBtn, setShowScrollBottomBtn] = useState<boolean>(false);
  
  // Support Request state
  const [showSupportModal, setShowSupportModal] = useState<boolean>(false);
  const [supportName, setSupportName] = useState<string>('');
  const [supportEmail, setSupportEmail] = useState<string>('');
  const [supportQuery, setSupportQuery] = useState<string>('');
  const [isSendingSupport, setIsSendingSupport] = useState<boolean>(false);

  const chatContainerRef = useRef<HTMLDivElement>(null);
  const chatBottomRef = useRef<HTMLDivElement>(null);

  const getStorageKey = (keySlug: string) => `eventform_helpdesk_chat_${keySlug}`;

  // Load event knowledge base and restore device-specific chat history
  useEffect(() => {
    let isMounted = true;
    async function loadData() {
      setLoading(true);
      try {
        const fetchedKb = await dbService.getKnowledgeBase(slugOrId);
        if (isMounted) {
          setKb(fetchedKb);
          if (fetchedKb) {
            dbService.recordHelpDeskInteraction(fetchedKb.eventId, true);
            // Check for device-specific saved chat history in localStorage
            const storageKey = getStorageKey(fetchedKb.eventId || slugOrId);
            const savedChat = localStorage.getItem(storageKey);
            if (savedChat) {
              try {
                const parsedMessages: ChatMessage[] = JSON.parse(savedChat);
                if (Array.isArray(parsedMessages) && parsedMessages.length > 0) {
                  setMessages(parsedMessages);
                  return;
                }
              } catch (e) {
                console.warn('Could not parse device chat storage:', e);
              }
            }

            // If no saved chat exists on this device, start fresh conversation
            const initialWelcome: ChatMessage[] = [
              {
                id: 'welcome-msg',
                sender: 'assistant',
                text: `Hello! Welcome to the official **${fetchedKb.eventTitle}** Help Desk. 👋\n\nI'm your 24/7 Event Concierge. I can help answer questions about the venue, schedule, dress code, directions, and guidelines. How can I assist you today?`,
                timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              },
            ];
            setMessages(initialWelcome);
            localStorage.setItem(storageKey, JSON.stringify(initialWelcome));
          }
        }
      } catch (err) {
        console.error('Failed to load event knowledge base:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    }
    loadData();
    return () => {
      isMounted = false;
    };
  }, [slugOrId]);

  // Persist device chat state whenever messages update
  const saveMessagesToDevice = (updatedMsgs: ChatMessage[]) => {
    if (!kb) return;
    const storageKey = getStorageKey(kb.eventId || slugOrId);
    try {
      localStorage.setItem(storageKey, JSON.stringify(updatedMsgs));
    } catch (e) {
      console.warn('Failed to persist chat to device storage:', e);
    }
  };

  const handleClearDeviceChat = () => {
    if (!kb) return;
    const freshWelcome: ChatMessage[] = [
      {
        id: `welcome-${Date.now()}`,
        sender: 'assistant',
        text: `Hello! Welcome back to **${kb.eventTitle}** Help Desk. 👋\n\nYour chat session has been refreshed. How can I help you today?`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ];
    setMessages(freshWelcome);
    saveMessagesToDevice(freshWelcome);
  };

  // Handle scroll detection for scroll-to-bottom button
  const handleScroll = () => {
    if (!chatContainerRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = chatContainerRef.current;
    const isFarFromBottom = scrollHeight - scrollTop - clientHeight > 120;
    setShowScrollBottomBtn(isFarFromBottom);
  };

  const initialScrollDone = useRef(false);

  const scrollToBottom = (smooth = true) => {
    chatBottomRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' });
  };

  useEffect(() => {
    if (!initialScrollDone.current && messages.length > 0) {
      initialScrollDone.current = true;
      if (chatContainerRef.current) {
        chatContainerRef.current.scrollTop = 0;
      }
      return;
    }

    if (!showScrollBottomBtn || isSending) {
      scrollToBottom(true);
    }
  }, [messages.length, isSending]);

  const renderFormattedText = (text: string, isUserBubble = false) => {
    const parts = text.split(/(\*\*.*?\*\*)/g);
    return (
      <span>
        {parts.map((part, i) => {
          if (part.startsWith('**') && part.endsWith('**')) {
            return (
              <strong
                key={i}
                className={isUserBubble ? 'font-extrabold text-[#050706]' : 'font-semibold text-white'}
              >
                {part.slice(2, -2)}
              </strong>
            );
          }
          return part;
        })}
      </span>
    );
  };

  const handleSendMessage = async (customMessage?: string) => {
    const textToSend = customMessage || inputText;
    if (!textToSend.trim() || isSending || !kb) return;

    const userText = textToSend.trim();
    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text: userText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    // Format chat history for context
    const recentHistory = messages.map((m) => ({
      sender: m.sender,
      text: m.text,
    }));

    const updatedWithUser = [...messages, userMsg];
    setMessages(updatedWithUser);
    saveMessagesToDevice(updatedWithUser);

    if (!customMessage) setInputText('');
    setIsSending(true);

    try {
      const res = await fetch('/api/helpdesk/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userMessage: userText,
          knowledgeBase: kb,
          chatHistory: recentHistory,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.success && data.answer) {
          const aiMsg: ChatMessage = {
            id: `ai-${Date.now()}`,
            sender: 'assistant',
            text: data.answer,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            requiresFallback: data.requiresFallback,
            fallbackDetails: data.fallbackDetails,
          };
          const updatedWithAi = [...updatedWithUser, aiMsg];
          setMessages(updatedWithAi);
          saveMessagesToDevice(updatedWithAi);
          dbService.recordHelpDeskInteraction(kb.eventId, false, userText, data.answer);
          return;
        }
      }
      
      // If server route returned 404/non-OK (e.g. Vercel static host), run instant universal client engine
      const localResult = answerFromKnowledgeBaseUniversal(userText, kb);
      const localAiMsg: ChatMessage = {
        id: `ai-loc-${Date.now()}`,
        sender: 'assistant',
        text: localResult.answer,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        requiresFallback: localResult.requiresFallback,
        fallbackDetails: localResult.fallbackDetails,
      };
      const updatedWithLocal = [...updatedWithUser, localAiMsg];
      setMessages(updatedWithLocal);
      saveMessagesToDevice(updatedWithLocal);
      dbService.recordHelpDeskInteraction(kb.eventId, false, userText, localResult.answer);
    } catch (err) {
      // Complete network resilience for static hosting environments like Vercel
      const localResult = answerFromKnowledgeBaseUniversal(userText, kb);
      const networkFallbackMsg: ChatMessage = {
        id: `ai-net-ok-${Date.now()}`,
        sender: 'assistant',
        text: localResult.answer,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        requiresFallback: localResult.requiresFallback,
        fallbackDetails: localResult.fallbackDetails,
      };
      const updatedWithResilient = [...updatedWithUser, networkFallbackMsg];
      setMessages(updatedWithResilient);
      saveMessagesToDevice(updatedWithResilient);
      dbService.recordHelpDeskInteraction(kb.eventId, false, userText, localResult.answer);
    } finally {
      setIsSending(false);
    }
  };


  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const handleSendSupportRequest = async () => {
    if (!kb || !supportName.trim() || !supportEmail.trim() || !supportQuery.trim() || isSendingSupport) return;
    setIsSendingSupport(true);
    try {
      await dbService.saveSupportRequest({
        eventId: kb.eventId,
        name: supportName.trim(),
        email: supportEmail.trim(),
        query: supportQuery.trim(),
      });
      alert('Support request sent successfully! Our team will reply to your email soon.');
      setShowSupportModal(false);
      setSupportName('');
      setSupportEmail('');
      setSupportQuery('');
    } catch (e) {
      alert('Failed to send support request. Please try again.');
    } finally {
      setIsSendingSupport(false);
    }
  };

  if (loading) {
    return (
      <div className="h-dvh w-full bg-[#050706] text-white flex flex-col items-center justify-center p-4">
        <div className="w-12 h-12 border-4 border-[#A3E635] border-t-transparent rounded-full animate-spin mb-4" />
        <p className="text-zinc-300 font-medium text-sm animate-pulse">Loading Event Concierge...</p>
      </div>
    );
  }

  if (!kb) {
    return (
      <div className="h-dvh w-full bg-[#050706] text-white flex flex-col items-center justify-center p-6 text-center">
        <div className="w-16 h-16 bg-red-500/10 text-red-400 rounded-full flex items-center justify-center mb-4 border border-red-500/20">
          <HelpCircle className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold mb-2">Help Desk Not Found</h2>
        <p className="text-zinc-400 text-sm max-w-md mb-6">
          The requested event help desk link does not exist or may have been updated.
        </p>
        <button
          onClick={() => (window.location.hash = '')}
          className="px-5 py-2.5 bg-[#A3E635] hover:bg-[#B4F71E] text-[#050706] font-extrabold rounded-xl text-sm transition-all shadow-lg cursor-pointer"
        >
          Return to Event Portal
        </button>
      </div>
    );
  }

  // Active contact channels
  const activeContacts: ContactOption[] = kb.contacts && kb.contacts.length > 0
    ? kb.contacts
    : [
        ...(kb.contactPhone ? [{ id: 'ph', type: 'phone' as const, label: 'Phone Desk', value: kb.contactPhone, link: `tel:${kb.contactPhone}` }] : []),
        ...(kb.whatsappLink ? [{ id: 'wa', type: 'whatsapp' as const, label: 'WhatsApp Concierge', value: 'WhatsApp', link: kb.whatsappLink }] : []),
        ...(kb.contactEmail ? [{ id: 'em', type: 'email' as const, label: 'Email', value: kb.contactEmail, link: `mailto:${kb.contactEmail}` }] : []),
      ];

  return (
    <div className="fixed inset-0 h-[100dvh] w-full bg-[#050706] text-zinc-100 flex flex-col font-sans relative overflow-hidden select-none max-w-full">
      {/* Subtle Background Glow */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[500px] h-[300px] bg-[#A3E635]/10 rounded-full blur-[120px] pointer-events-none" />

      {/* Header Bar */}
      <header className="shrink-0 z-20 backdrop-blur-xl bg-[#0D110E]/95 border-b border-white/10 px-3 sm:px-4 py-3 flex items-center justify-between shadow-md">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="relative shrink-0">
            <BrandLogo variant="dark" size="md" showText={false} />
            <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-emerald-500 border-2 border-[#0D110E] rounded-full" />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-bold text-sm sm:text-lg text-white truncate max-w-[170px] sm:max-w-md leading-tight">
                {kb.eventTitle}
              </h1>
            </div>
            <p className="text-[10px] sm:text-[11px] text-zinc-400 flex items-center gap-1 font-medium mt-0.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#A3E635] shrink-0" />
              <span>Official Event Concierge • Powered by Forgex Network</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            onClick={handleClearDeviceChat}
            className="p-2 sm:px-3 sm:py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 hover:text-white text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
            title="Start fresh conversation on this device"
          >
            <RefreshCw className="w-3.5 h-3.5 text-zinc-400" />
            <span className="hidden sm:inline">New Chat</span>
          </button>
          <button
            onClick={() => setShowInfoModal(true)}
            className="p-2 sm:px-3 sm:py-1.5 rounded-xl bg-lime-400/15 hover:bg-lime-400/25 border border-lime-400/35 text-[#A3E635] text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
            title="Event Guide Info"
          >
            <Info className="w-4 h-4 text-[#A3E635]" />
            <span className="hidden sm:inline">Event Guide</span>
          </button>
        </div>

      </header>

      {/* Scrollable Message Feed (Mobile Vertical Scroll Optimized) */}
      <div
        ref={chatContainerRef}
        onScroll={handleScroll}
        className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-4 py-4 space-y-3.5 max-w-3xl w-full mx-auto relative scrollbar-none touch-pan-y overscroll-contain"
      >
        {messages.map((msg) => {
          const isUser = msg.sender === 'user';
          return (
            <div
              key={msg.id}
              className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} animate-in fade-in duration-200`}
            >
              <div className="flex items-end gap-2.5 max-w-[88%] sm:max-w-[78%]">
                {!isUser && (
                  <div className="w-7 h-7 rounded-xl bg-lime-400/15 border border-lime-400/35 text-[#A3E635] flex items-center justify-center shrink-0 text-[10px] font-black mb-1" title="Event Concierge">
                    <Sparkles className="w-3.5 h-3.5 text-[#A3E635]" />
                  </div>
                )}

                <div
                  className={`rounded-2xl px-4 py-3 text-xs sm:text-sm leading-relaxed tracking-normal ${
                    isUser
                      ? 'bg-[#A3E635] text-[#050706] font-medium rounded-br-xs shadow-md shadow-lime-400/15'
                      : 'bg-[#0D110E] border border-white/10 text-zinc-100 rounded-bl-xs shadow-sm'
                  }`}
                >
                  <div className="whitespace-pre-wrap break-words">{renderFormattedText(msg.text, isUser)}</div>

                  {/* Fallback Contact Card (if unanswerable question or explicit contact request) */}
                  {!isUser && msg.requiresFallback && (
                    <div className="mt-3.5 pt-3 border-t border-white/10 bg-[#050706]/80 rounded-xl p-3 border border-lime-400/25">
                      <p className="text-[11px] text-[#A3E635] font-semibold mb-2.5 flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-[#A3E635]" />
                        <span>{msg.fallbackDetails?.message || kb.fallbackMessage || 'Event Support Options:'}</span>
                      </p>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        {(msg.fallbackDetails?.contacts || activeContacts).map((cnt, idx) => (
                          <a
                            key={cnt.id || idx}
                            href={cnt.link || '#'}
                            target={cnt.link?.startsWith('http') ? '_blank' : '_self'}
                            rel="noopener noreferrer"
                            className="flex items-center justify-between p-2.5 rounded-xl bg-[#0D110E] hover:bg-white/10 border border-white/10 text-zinc-200 font-medium transition-all active:scale-95 group"
                          >
                            <div className="flex items-center gap-2 truncate">
                              {cnt.type === 'phone' && <Phone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                              {cnt.type === 'whatsapp' && <MessageSquare className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                              {cnt.type === 'email' && <Mail className="w-3.5 h-3.5 text-[#A3E635] shrink-0" />}
                              {cnt.type === 'website' && <Globe className="w-3.5 h-3.5 text-[#A3E635] shrink-0" />}
                              {cnt.type === 'social' && <ExternalLink className="w-3.5 h-3.5 text-lime-300 shrink-0" />}
                              {cnt.type === 'other' && <HelpCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                              <span className="truncate">{cnt.label || cnt.value}</span>
                            </div>
                            <ChevronRight className="w-3 h-3 text-zinc-500 group-hover:text-white transition-colors" />
                          </a>
                        ))}
                      </div>

                      <button
                        onClick={() => setShowSupportModal(true)}
                        className="w-full mt-3 flex items-center justify-center gap-2 p-2.5 rounded-xl bg-[#A3E635] hover:bg-[#B4F71E] text-[#050706] font-extrabold text-xs transition-all active:scale-95 cursor-pointer"
                      >
                        <Mail className="w-3.5 h-3.5" /> Request Human Support
                      </button>
                    </div>
                  )}

                  <div
                    className={`text-[10px] mt-1.5 text-right ${
                      isUser ? 'text-[#050706]/70 font-semibold' : 'text-zinc-500'
                    }`}
                  >
                    {msg.timestamp}
                  </div>
                </div>
              </div>
            </div>
          );
        })}

        {/* Animated Typing Indicator */}
        {isSending && (
          <div className="flex items-center gap-2.5 text-zinc-400 text-xs">
            <div className="w-7 h-7 rounded-xl bg-lime-400/15 border border-lime-400/35 text-[#A3E635] flex items-center justify-center shrink-0">
              <Sparkles className="w-3.5 h-3.5 text-[#A3E635]" />
            </div>
            <div className="bg-[#0D110E] border border-white/10 rounded-2xl rounded-bl-xs px-4 py-3 flex items-center gap-1.5 shadow-sm">
              <span className="w-2 h-2 bg-[#A3E635] rounded-full animate-bounce [animation-delay:-0.3s]" />
              <span className="w-2 h-2 bg-[#A3E635] rounded-full animate-bounce [animation-delay:-0.15s]" />
              <span className="w-2 h-2 bg-[#A3E635] rounded-full animate-bounce" />
            </div>
          </div>
        )}

        <div ref={chatBottomRef} />
      </div>

      {/* Floating Scroll to Bottom Button */}
      {showScrollBottomBtn && (
        <button
          onClick={() => scrollToBottom(true)}
          className="absolute bottom-20 right-6 z-30 p-2.5 bg-[#A3E635] hover:bg-[#B4F71E] text-[#050706] rounded-full shadow-xl border border-lime-500/40 transition-all active:scale-90 flex items-center justify-center cursor-pointer"
          title="Scroll to latest"
        >
          <ArrowDown className="w-4 h-4" />
        </button>
      )}

      {/* Suggested Quick Questions */}
      {messages.length < 4 && kb && (
        <div className="shrink-0 px-4 py-1.5 max-w-3xl w-full mx-auto overflow-x-auto scrollbar-none flex items-center gap-2">
          <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider shrink-0 mr-1">
            Suggested:
          </span>
          {kb.venueDetails && (
            <button
              onClick={() => handleSendMessage('Where is the venue and directions?')}
              className="px-3 py-1.5 rounded-xl bg-[#0D110E] hover:bg-white/10 border border-white/10 text-zinc-300 hover:text-white text-xs whitespace-nowrap transition-all shrink-0 flex items-center gap-1.5 active:scale-95 cursor-pointer"
            >
              <MapPin className="w-3 h-3 text-[#A3E635]" /> Venue & Directions
            </button>
          )}
          {kb.scheduleDetails && (
            <button
              onClick={() => handleSendMessage('What is the schedule and door times?')}
              className="px-3 py-1.5 rounded-xl bg-[#0D110E] hover:bg-white/10 border border-white/10 text-zinc-300 hover:text-white text-xs whitespace-nowrap transition-all shrink-0 flex items-center gap-1.5 active:scale-95 cursor-pointer"
            >
              <Calendar className="w-3 h-3 text-[#A3E635]" /> Schedule & Timing
            </button>
          )}
          {kb.dressCode && (
            <button
              onClick={() => handleSendMessage('What is the dress code?')}
              className="px-3 py-1.5 rounded-xl bg-[#0D110E] hover:bg-white/10 border border-white/10 text-zinc-300 hover:text-white text-xs whitespace-nowrap transition-all shrink-0 active:scale-95 cursor-pointer"
            >
              👔 Dress Code
            </button>
          )}
        </div>
      )}

      {/* Anchored Input Footer */}
      <footer className="shrink-0 z-20 backdrop-blur-xl bg-[#0D110E]/95 border-t border-white/10 p-3 sm:p-4">
        <div className="max-w-3xl w-full mx-auto relative flex items-center gap-2">
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={`Ask a question about ${kb.eventTitle}...`}
            disabled={isSending}
            className="w-full bg-[#050706] border border-white/15 focus:border-[#A3E635] rounded-2xl px-4 py-3 pr-12 text-xs sm:text-sm text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#A3E635]/20 transition-all disabled:opacity-50"
          />
          <button
            onClick={() => handleSendMessage()}
            disabled={!inputText.trim() || isSending}
            className="absolute right-2 top-2 bottom-2 px-3.5 bg-[#A3E635] hover:bg-[#B4F71E] text-[#050706] rounded-xl flex items-center justify-center transition-all disabled:opacity-40 disabled:cursor-not-allowed shadow-md shadow-lime-400/20 active:scale-95 cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </footer>

      {/* Event Info Modal */}
      {showInfoModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0D110E] border border-white/15 rounded-3xl max-w-lg w-full p-6 text-zinc-200 max-h-[85vh] overflow-y-auto relative animate-in zoom-in-95 duration-150 shadow-2xl">
            <button
              onClick={() => setShowInfoModal(false)}
              className="absolute top-4 right-4 text-zinc-400 hover:text-white p-2 rounded-full bg-white/5 hover:bg-white/10 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <h3 className="text-lg font-bold text-white mb-1 flex items-center gap-2">
              <Info className="w-5 h-5 text-[#A3E635]" /> {kb.eventTitle} Event Guide
            </h3>

            {/* Church / Venue Photo Banner if present */}
            {kb.venueImage && (
              <div className="my-3 rounded-2xl overflow-hidden border border-white/10 shadow-md">
                <img
                  src={kb.venueImage}
                  alt={kb.eventTitle}
                  className="w-full h-44 object-cover"
                />
              </div>
            )}

            <p className="text-xs text-zinc-400 mb-5 leading-relaxed">{kb.overview}</p>

            <div className="space-y-4 text-xs">
              {kb.venueDetails && (
                <div className="p-3.5 bg-[#050706] rounded-2xl border border-white/10">
                  <h4 className="font-semibold text-[#A3E635] mb-1 flex items-center gap-1.5">
                    <MapPin className="w-4 h-4" /> Venue & Location
                  </h4>
                  <p className="text-zinc-300 leading-relaxed">{kb.venueDetails}</p>
                </div>
              )}

              {kb.scheduleDetails && (
                <div className="p-3.5 bg-[#050706] rounded-2xl border border-white/10">
                  <h4 className="font-semibold text-[#A3E635] mb-1 flex items-center gap-1.5">
                    <Calendar className="w-4 h-4" /> Schedule & Timetable
                  </h4>
                  <p className="text-zinc-300 leading-relaxed">{kb.scheduleDetails}</p>
                </div>
              )}

              {kb.dressCode && (
                <div className="p-3.5 bg-[#050706] rounded-2xl border border-white/10">
                  <h4 className="font-semibold text-amber-400 mb-1">👔 Dress Code</h4>
                  <p className="text-zinc-300">{kb.dressCode}</p>
                </div>
              )}

              {/* Dynamic Custom Sections */}
              {kb.sections && kb.sections.length > 0 && kb.sections.map((sec) => (
                <div key={sec.id} className="p-3.5 bg-[#050706] rounded-2xl border border-white/10">
                  <h4 className="font-semibold text-[#A3E635] mb-1">{sec.title}</h4>
                  <p className="text-zinc-300 leading-relaxed whitespace-pre-wrap">{sec.content}</p>
                </div>
              ))}

              {/* Contact Channels */}
              <div className="p-3.5 bg-lime-400/10 rounded-2xl border border-lime-400/25">
                <h4 className="font-semibold text-[#A3E635] mb-2">Organizer Support Channels</h4>
                <div className="space-y-2">
                  {activeContacts.map((cnt, idx) => (
                    <a
                      key={cnt.id || idx}
                      href={cnt.link || '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 p-2 rounded-xl bg-[#050706] border border-white/10 text-zinc-200 font-medium hover:bg-white/10 transition"
                    >
                      <span className="font-bold text-[#A3E635]">{cnt.label}:</span>
                      <span className="truncate">{cnt.value}</span>
                    </a>
                  ))}
                </div>
              </div>
            </div>

            <button
              onClick={() => setShowInfoModal(false)}
              className="w-full mt-6 py-3 bg-white/10 hover:bg-white/15 text-white font-semibold rounded-2xl text-xs transition-all active:scale-98 cursor-pointer"
            >
              Close Guide
            </button>
          </div>
        </div>
      )}
      {showSupportModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0D110E] border border-white/15 rounded-3xl max-w-sm w-full p-6 text-zinc-200 relative animate-in zoom-in-95 duration-150">
            <button onClick={() => setShowSupportModal(false)} className="absolute top-4 right-4 text-zinc-400 hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
            <h3 className="text-lg font-bold text-white mb-4">Request Human Support</h3>
            <div className="space-y-3">
              <input type="text" placeholder="Your Name" value={supportName} onChange={(e) => setSupportName(e.target.value)} className="w-full bg-[#050706] border border-white/15 focus:border-[#A3E635] rounded-xl p-3 text-sm text-white focus:outline-none" />
              <input type="email" placeholder="Your Email" value={supportEmail} onChange={(e) => setSupportEmail(e.target.value)} className="w-full bg-[#050706] border border-white/15 focus:border-[#A3E635] rounded-xl p-3 text-sm text-white focus:outline-none" />
              <textarea placeholder="How can we help you?" value={supportQuery} onChange={(e) => setSupportQuery(e.target.value)} className="w-full bg-[#050706] border border-white/15 focus:border-[#A3E635] rounded-xl p-3 text-sm text-white focus:outline-none" rows={4} />
              <button onClick={handleSendSupportRequest} disabled={isSendingSupport} className="w-full py-3 bg-[#A3E635] hover:bg-[#B4F71E] text-[#050706] font-extrabold rounded-xl text-sm disabled:opacity-50 cursor-pointer">
                {isSendingSupport ? 'Sending...' : 'Send Request'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
