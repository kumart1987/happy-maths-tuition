import React, { createContext, useCallback, useContext, useRef, useState } from 'react';

interface FeedbackCtx {
  toast: (msg: string) => void;
  party: () => void;
}

const FeedbackContext = createContext<FeedbackCtx>({ toast: () => {}, party: () => {} });

const SYMBOLS = ['+', '×', '=', '÷', '★', '+', '×', '★', '=', '÷', '+', '★'];
const COLORS = ['#FFB751', '#FF847D', '#5070FF', '#3CB02B'];

export function FeedbackProvider({ children }: { children: React.ReactNode }) {
  const [message, setMessage] = useState('');
  const [confettiKey, setConfettiKey] = useState(0);
  const timerRef = useRef<number | null>(null);

  const toast = useCallback((msg: string) => {
    setMessage(msg);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setMessage(''), 2800);
  }, []);

  const party = useCallback(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    setConfettiKey((k) => k + 1);
    window.setTimeout(() => setConfettiKey(0), 2100);
  }, []);

  return (
    <FeedbackContext.Provider value={{ toast, party }}>
      {children}
      {message && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
      {confettiKey > 0 &&
        SYMBOLS.map((sym, i) => (
          <span
            key={`${confettiKey}-${i}`}
            className="pop-confetti"
            aria-hidden="true"
            style={{
              left: `${i * 8 + 3}%`,
              color: COLORS[i % 4],
              animationDelay: `${(i % 5) * 0.1}s`,
            }}
          >
            {sym}
          </span>
        ))}
    </FeedbackContext.Provider>
  );
}

export function useFeedback() {
  return useContext(FeedbackContext);
}
