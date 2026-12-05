import React, { createContext, useContext, useState, useCallback, ReactNode } from 'react';
import { ToastMessage } from '../types';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

interface ToastContextType {
  showToast: (message: string, type?: 'success' | 'error' | 'info', title?: string) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

export const ToastProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, type: 'success' | 'error' | 'info' = 'success', title?: string) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
      const newToast: ToastMessage = { id, type, title, message };

      setToasts((prev) => [...prev, newToast]);

      // Automatically remove popup after exactly 3 seconds (3000ms)
      setTimeout(() => {
        removeToast(id);
      }, 3000);
    },
    [removeToast]
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}

      {/* Floating Action Popups Container */}
      <div className="fixed bottom-20 sm:bottom-6 right-4 sm:right-6 z-50 flex flex-col gap-2.5 max-w-sm w-full pointer-events-none">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`pointer-events-auto rounded-2xl p-4 shadow-2xl border backdrop-blur-md transition-all duration-300 animate-in slide-in-from-bottom-5 fade-in relative overflow-hidden ${
              toast.type === 'error'
                ? 'bg-[#0F1B15]/95 text-[#E8E8E8] border-red-400/60'
                : 'bg-[#0F1B15]/95 text-[#E8E8E8] border-[#C0FD02]/50'
            }`}
          >
            <div className="flex items-start gap-3">
              {toast.type === 'success' && (
                <div className="w-6 h-6 rounded-full bg-[#C0FD02]/20 text-[#C0FD02] flex items-center justify-center shrink-0 mt-0.5">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
              )}
              {toast.type === 'error' && (
                <div className="w-6 h-6 rounded-full bg-red-500/20 text-red-400 flex items-center justify-center shrink-0 mt-0.5">
                  <AlertCircle className="w-4 h-4" />
                </div>
              )}
              {toast.type === 'info' && (
                <div className="w-6 h-6 rounded-full bg-[#C0FD02]/20 text-[#C0FD02] flex items-center justify-center shrink-0 mt-0.5">
                  <Info className="w-4 h-4" />
                </div>
              )}

              <div className="flex-1 min-w-0 pr-2">
                {toast.title && (
                  <div
                    className={`text-xs font-extrabold leading-tight tracking-tight mb-0.5 ${
                      toast.type === 'error' ? 'text-red-300' : 'text-[#C0FD02]'
                    }`}
                  >
                    {toast.title}
                  </div>
                )}
                <div className="text-xs font-medium text-[#E8E8E8] leading-relaxed">
                  {toast.message}
                </div>
              </div>

              <button
                type="button"
                onClick={() => removeToast(toast.id)}
                className="text-[#E8E8E8]/60 hover:text-[#E8E8E8] transition p-1 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* 3-Second Automatic Progress Bar */}
            <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-white/10">
              <div
                className={`h-full animate-[toastProgress_3s_linear_forwards] ${
                  toast.type === 'error' ? 'bg-red-400' : 'bg-[#C0FD02]'
                }`}
                style={{
                  animation: 'toastCountdown 3s linear forwards',
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};

export const useToast = () => {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
};
