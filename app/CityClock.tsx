"use client";

import { useEffect, useState } from "react";

type Props = { timeZone: string; onReady?: (timeZone: string) => void };
type ClockParts = { hour: number; minute: number; second: number; millisecond: number };

function Flag({ country }: { country: "sa" | "us" }) {
  if (country === "sa") {
    return (
      <svg className="clockFlag clockFlagSaudi" viewBox="0 0 36 24" role="img" aria-label="علم المملكة العربية السعودية">
        <rect x=".5" y=".5" width="35" height="23" rx="3" fill="#006C35" stroke="#ffffff" strokeOpacity=".22"/>
        <text x="18" y="9.2" textAnchor="middle" fill="#fff" fontSize="3.15" fontWeight="700" direction="rtl">لا إله إلا الله محمد رسول الله</text>
        <path d="M8 15.5h20.5c1.3 0 1.8.6 1.1 1.2-.5.5-1.5.5-2.4.5H8.5" fill="none" stroke="#fff" strokeWidth="1.05" strokeLinecap="round"/>
        <path d="M7 15.5h2.5" stroke="#fff" strokeWidth="1.05" strokeLinecap="round"/>
      </svg>
    );
  }
  return (
    <svg className="clockFlag clockFlagUS" viewBox="0 0 36 24" role="img" aria-label="علم الولايات المتحدة الأمريكية">
      <defs><clipPath id="usFlagClip"><rect x=".5" y=".5" width="35" height="23" rx="3"/></clipPath></defs>
      <g clipPath="url(#usFlagClip)">
        <rect width="36" height="24" fill="#fff"/>
        {Array.from({length:7},(_,i)=><rect key={i} x="0" y={i*3.7} width="36" height="1.85" fill="#B22234"/>)}
        <rect x=".5" y=".5" width="15.2" height="12.8" fill="#3C3B6E"/>
        {Array.from({length:4},(_,row)=>Array.from({length:5},(_,col)=><circle key={row+"-"+col} cx={2+col*2.7+(row%2?1.2:0)} cy={2+row*2.8} r=".48" fill="#fff"/>))}
      </g>
      <rect x=".5" y=".5" width="35" height="23" rx="3" fill="none" stroke="#ffffff" strokeOpacity=".28"/>
    </svg>
  );
}

export default function CityClock({ timeZone, onReady }: Props) {
  const [time, setTime] = useState<ClockParts | null>(null);

  useEffect(() => {
    const update = () => {
      const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23"
      }).formatToParts(new Date());
      const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
      const hour = Number(values.hour || 0);
      const minute = Number(values.minute || 0);
      const second = Number(values.second || 0);
      setTime({ hour, minute, second, millisecond: new Date().getMilliseconds() });
    };
    update();
    onReady?.(timeZone);
    const timer = window.setInterval(update, 40);
    return () => window.clearInterval(timer);
  }, [timeZone]);

  const fraction = time ? time.second + time.millisecond / 1000 : 0;
  const hourAngle = time ? (time.hour % 12) * 30 + time.minute * 0.5 + fraction / 120 : 0;
  const minuteAngle = time ? time.minute * 6 + fraction * 0.1 : 0;
  const secondAngle = time ? fraction * 6 : 0;
  const isSaudi = timeZone === "Asia/Riyadh";

  return (
    <div className="cityClock" aria-label={isSaudi ? "ساعة الرياض" : "ساعة واشنطن"}>
      <Flag country={isSaudi ? "sa" : "us"} />
      <div className="clockFace" role="img" aria-label={isSaudi ? "ساعة الرياض" : "ساعة واشنطن"}>
        <span className="clockNumber twelve">12</span>
        <span className="clockNumber three">3</span>
        <span className="clockNumber six">6</span>
        <span className="clockNumber nine">9</span>
        <span className="clockHand clockHour" style={{ transform: `translateX(-50%) rotate(${hourAngle}deg)` }} />
        <span className="clockHand clockMinute" style={{ transform: `translateX(-50%) rotate(${minuteAngle}deg)` }} />
        <span className="clockHand clockSecond" style={{ transform: `translateX(-50%) rotate(${secondAngle}deg)` }} />
        <span className="clockPin" />
      </div>
    </div>
  );
}
