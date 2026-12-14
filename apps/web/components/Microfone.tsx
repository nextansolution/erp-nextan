'use client';

import { Mic, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

/**
 * Botão de microfone: a pessoa fala e o texto aparece na caixa (ditado do próprio
 * navegador, em português). Funciona no Chrome do Android e do computador, no
 * Edge e no Safari do iPhone. Onde o navegador não tem ditado, o botão não aparece.
 */
export function Microfone({ aoFalar, desativado = false, className = '' }: { aoFalar: (texto: string, final: boolean) => void; desativado?: boolean; className?: string }) {
  const [suportado, setSuportado] = useState(false);
  const [ouvindo, setOuvindo] = useState(false);
  const [erro, setErro] = useState('');
  const rec = useRef<any>(null);

  useEffect(() => {
    const w = window as any;
    setSuportado(!!(w.SpeechRecognition || w.webkitSpeechRecognition));
    return () => rec.current?.abort?.();
  }, []);

  function alternar() {
    if (ouvindo) {
      rec.current?.stop();
      return;
    }
    const w = window as any;
    const R = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!R) return;
    const r = new R();
    r.lang = 'pt-BR';
    r.interimResults = true;
    r.continuous = false;
    r.onresult = (e: any) => {
      let texto = '';
      let final = false;
      for (let i = 0; i < e.results.length; i++) {
        texto += e.results[i][0].transcript;
        final = e.results[i].isFinal;
      }
      aoFalar(texto.trim(), final);
    };
    r.onerror = (e: any) => {
      setErro(e?.error === 'not-allowed' || e?.error === 'service-not-allowed' ? 'Libere o microfone para este site no navegador.' : e?.error === 'no-speech' ? 'Não ouvi nada. Toque e fale de novo.' : '');
    };
    r.onend = () => setOuvindo(false);
    rec.current = r;
    setErro('');
    setOuvindo(true);
    try {
      r.start();
    } catch {
      setOuvindo(false);
    }
  }

  if (!suportado) return null;
  return (
    <div className="relative">
      <button
        type="button"
        onClick={alternar}
        disabled={desativado}
        aria-label={ouvindo ? 'Parar de ouvir' : 'Falar'}
        title={ouvindo ? 'Parar de ouvir' : 'Falar'}
        className={`flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl border transition disabled:opacity-50 ${
          ouvindo ? 'animate-pulse border-red-300 bg-red-50 text-red-600' : 'border-slate-300 bg-white text-slate-600 hover:border-marca hover:text-marca'
        } ${className}`}
      >
        {ouvindo ? <Square className="h-4 w-4" fill="currentColor" /> : <Mic className="h-5 w-5" />}
      </button>
      {erro && <p className="absolute bottom-full right-0 mb-2 w-56 rounded-lg bg-slate-800 px-3 py-2 text-xs text-white shadow">{erro}</p>}
    </div>
  );
}
