"use client";

import { useEffect, useState } from "react";

type Props = { timeZone: string; onReady?: (timeZone: string) => void };
type ClockParts = { hour: number; minute: number; second: number; millisecond: number };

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

  return (
    <div className="cityClock" aria-label={timeZone === "Asia/Riyadh" ? "ساعة الرياض" : "ساعة واشنطن"}>
      <div className="clockFace" role="img" aria-label={timeZone === "Asia/Riyadh" ? "ساعة الرياض" : "ساعة واشنطن"}>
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
