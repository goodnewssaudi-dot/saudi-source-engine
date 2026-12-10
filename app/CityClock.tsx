"use client";

import { useEffect, useRef } from "react";

type Props = { timeZone: string; onReady?: (timeZone: string) => void };

function Flag({ country }: { country: "sa" | "us" }) {
  if (country === "sa") {
    return <img className="clockFlag clockFlagSaudi" src="https://cms.saudiflag.sa/uploads/flag_cb4beab1dd.jpg" alt="علم المملكة العربية السعودية" draggable={false} />;
  }
  return <img className="clockFlag clockFlagUS" src="https://commons.wikimedia.org/wiki/Special:FilePath/Flag_of_the_United_States_(official_proportions).svg" alt="علم الولايات المتحدة الأمريكية" draggable={false} />;
}

export default function CityClock({ timeZone, onReady }: Props) {
  const face = useRef<HTMLDivElement>(null);
  const hourHand = useRef<HTMLSpanElement>(null);
  const minuteHand = useRef<HTMLSpanElement>(null);
  const secondHand = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23"
    });
    let frame = 0;
    let lastEpochSecond = -1;
    let local = { hour: 0, minute: 0, second: 0 };

    const animate = () => {
      const now = Date.now();
      const epochSecond = Math.floor(now / 1000);
      if (epochSecond !== lastEpochSecond) {
        const values = Object.fromEntries(formatter.formatToParts(new Date(now)).map(part => [part.type, part.value]));
        local = { hour: Number(values.hour || 0), minute: Number(values.minute || 0), second: Number(values.second || 0) };
        lastEpochSecond = epochSecond;
      }

      const fraction = (now % 1000) / 1000;
      const seconds = local.second + fraction;
      const hourAngle = (local.hour % 12) * 30 + local.minute * 0.5 + seconds / 120;
      const minuteAngle = local.minute * 6 + seconds * 0.1;
      const secondAngle = seconds * 6;

      if (hourHand.current) hourHand.current.style.transform = `translate3d(-50%,0,0) rotate(${hourAngle}deg)`;
      if (minuteHand.current) minuteHand.current.style.transform = `translate3d(-50%,0,0) rotate(${minuteAngle}deg)`;
      if (secondHand.current) secondHand.current.style.transform = `translate3d(-50%,0,0) rotate(${secondAngle}deg)`;
      frame = requestAnimationFrame(animate);
    };

    animate();
    onReady?.(timeZone);
    return () => cancelAnimationFrame(frame);
  }, [timeZone, onReady]);

  const isSaudi = timeZone === "Asia/Riyadh";
  return (
    <div className="cityClock" aria-label={isSaudi ? "ساعة الرياض" : "ساعة واشنطن"}>
      <Flag country={isSaudi ? "sa" : "us"} />
      <div ref={face} className="clockFace" role="img" aria-label={isSaudi ? "ساعة الرياض" : "ساعة واشنطن"}>
        <span className="clockNumber twelve">12</span>
        <span className="clockNumber three">3</span>
        <span className="clockNumber six">6</span>
        <span className="clockNumber nine">9</span>
        <span ref={hourHand} className="clockHand clockHour" />
        <span ref={minuteHand} className="clockHand clockMinute" />
        <span ref={secondHand} className="clockHand clockSecond" />
        <span className="clockPin" />
      </div>
    </div>
  );
}
