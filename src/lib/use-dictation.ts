import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

/** one spoken Bangla sentence: `text` grows while it is said, onDone gets it when the speaker stops */
export function useDictation(onDone: (said: string) => void) {
  const [listening, setListening] = useState(false);
  const [text, setText] = useState("");
  const [supported, setSupported] = useState(false);
  const rec = useRef<any>(null);
  const heard = useRef("");
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) return;
    setSupported(true);
    const r = new SR();
    r.lang = "bn-BD";
    r.continuous = false;
    r.interimResults = true;
    r.maxAlternatives = 1;
    r.onresult = (e: any) => {
      // Android repeats the sentence so far in every result instead of adding to it
      let acc = "";
      for (let i = 0; i < e.results.length; i++) {
        const t = String(e.results[i][0]?.transcript ?? "").trim();
        if (!t) continue;
        if (acc && t.startsWith(acc)) acc = t;
        else if (!acc.endsWith(t)) acc = acc ? `${acc} ${t}` : t;
      }
      heard.current = acc;
      setText(acc);
    };
    r.onerror = (e: any) => {
      const err = String(e?.error ?? "");
      if (err === "not-allowed" || err === "service-not-allowed") toast.error("মাইক ব্যবহারের অনুমতি দিন (ব্রাউজারের সেটিংসে)।");
      else if (err === "network") toast.error("ইন্টারনেট ছাড়া মুখে বলা যাচ্ছে না।");
      else if (err === "no-speech") toast.message("কিছু শুনতে পাইনি, আবার মাইক চাপুন।");
    };
    r.onend = () => {
      setListening(false);
      const said = heard.current.trim();
      if (said) done.current(said);
    };
    rec.current = r;
    return () => { r.onend = null; try { r.abort(); } catch { /* not running */ } };
  }, []);

  const toggle = () => {
    if (!rec.current) return;
    if (listening) { try { rec.current.stop(); } catch { /* not running */ } return; }
    heard.current = "";
    setText("");
    setListening(true);
    try { rec.current.start(); } catch { setListening(false); }
  };
  return { supported, listening, text, toggle };
}
