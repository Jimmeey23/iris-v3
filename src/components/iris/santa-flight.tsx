"use client";

import * as React from "react";
import { isFestive } from "@/lib/iris/festive";
import { useSettingsStore } from "@/lib/iris/settings-store";

const SEEN = "iris-santa-seen";

/** One leg: thigh and shin swing separately so the run reads as a gallop. */
function Leg({ x, y, far, delay }: { x: number; y: number; far?: boolean; delay: number }) {
  const style = { animationDelay: `${delay}s` };
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className="xmas-thigh" style={style}>
        <g transform="translate(0 24)">
          <g className="xmas-shin" style={style}>
            <path d="M-4-2L-2.6 22H3L4-2Z" fill={far ? "#5f3a20" : "#80502d"} />
            <path d="M-3 20.5H3.4L6.4 27H-3.4Z" fill="#2b1a10" />
          </g>
        </g>
        <path d="M-10-6C-10 9-5 17-4 26H4.4C6 15 11 8 10-6Z" fill={far ? "#6d4326" : "#94602f"} />
      </g>
    </g>
  );
}

function Reindeer({ x, y, lead, delay }: { x: number; y: number; lead?: boolean; delay: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(1.18)`}>
      <g className="xmas-lope" style={{ animationDelay: `${delay}s` }}>
        <Leg x={41} y={76} far delay={delay - 0.36} />
        <Leg x={90} y={73} far delay={delay - 0.07} />
        {/* antlers */}
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M111 23C112 13 118 6 117-6M114 11C120 9 124 4 125-2" stroke="#8d6a45" strokeWidth="3.4" />
          <path d="M104 24C101 13 92 8 91-7M98 11C91 11 85 7 83 1M93 1C98-1 101-5 101-11" stroke="#c9a273" strokeWidth="3.8" />
        </g>
        {/* tail */}
        <path d="M29 62C20 58 15 51 17 45C25 45 33 51 35 58Z" fill="#94602f" />
        <path d="M27 60C21 57 18 52 19 48C24 50 29 54 31 59Z" fill="#fff3e2" />
        {/* body, neck and head */}
        <path d="M27 66C28 54 43 50 59 53C73 55 83 53 90 45C95 39 96 31 101 25C106 20 114 20 119 24C124 28 131 30 134 34C136 39 132 43 127 43C121 43 117 43 114 47C110 53 109 60 105 68C101 78 91 82 79 80C65 78 57 82 47 86C34 89 24 80 27 66Z" fill="#a56b36" />
        <path d="M37 85C50 80 62 75 78 78C92 79 100 74 104 68C101 78 91 82 79 80C65 78 57 82 47 86C43 87 40 87 37 85Z" fill="#e7c69a" />
        <path d="M114 47C110 53 109 60 105 68C102 74 98 77 94 78C96 66 100 54 107 45C109 43 112 44 114 47Z" fill="#f1dcbd" />
        <path d="M124 42C128 43.500 134 41 134 36C131 37 127 38 124 42Z" fill="#e7c69a" />
        <path d="M103 27C97 25 91 26 88 30C93 34 100 34 105 31Z" fill="#8a5527" />
        <circle cx="117" cy="31" r="2.4" fill="#22140c" /><circle cx="117.800" cy="30.200" r=".8" fill="#fff" />
        {lead && <circle className="xmas-nose" cx="133" cy="35" r="10" fill="#ff3b3b" opacity=".35" />}
        <circle cx="133" cy="35" r={lead ? 4.4 : 3} fill={lead ? "#ff2f36" : "#2b1a10"} />
        {/* harness */}
        <path d="M59 53C57 63 58 72 61 80" stroke="#c81e2e" strokeWidth="7" fill="none" />
        <path d="M59 53C57 63 58 72 61 80" stroke="#f3c44c" strokeWidth="1.4" fill="none" />
        <path d="M91 44C95 51 103 55 111 54" stroke="#c81e2e" strokeWidth="6.500" strokeLinecap="round" fill="none" />
        <circle cx="96" cy="51.500" r="2.800" fill="#f3c44c" /><circle cx="103" cy="55" r="2.800" fill="#f3c44c" /><circle cx="110" cy="55.500" r="2.800" fill="#f3c44c" />
        <path d="M60 64C74 66 88 60 96 52" stroke="#7d1420" strokeWidth="2.200" fill="none" />
        <Leg x={36} y={76} delay={delay - 0.29} />
        <Leg x={95} y={72} delay={delay} />
      </g>
    </g>
  );
}

function Sleigh() {
  return (
    <g className="xmas-sleigh">
      {/* sack and presents */}
      <g transform="rotate(-14 52 40)"><rect x="36" y="22" width="32" height="32" rx="3" fill="#2f7fb8" /><path d="M52 22V54M36 36H68" stroke="#fff" strokeWidth="4.500" /><path d="M52 22C44 10 36 16 52 22C60 10 68 16 52 22Z" fill="#fff" /></g>
      <g transform="rotate(12 80 48)"><rect x="66" y="32" width="26" height="30" rx="3" fill="#f3c44c" /><path d="M79 32V62" stroke="#c81e2e" strokeWidth="4.500" /><path d="M79 32C72 22 65 27 79 32C86 22 93 27 79 32Z" fill="#c81e2e" /></g>
      <path d="M34 116C20 88 28 58 48 54C58 60 76 60 86 53C106 62 108 92 98 118Z" fill="#1c6b4a" />
      <path d="M48 54C58 60 76 60 86 53C92 56 96 60 99 65C82 74 54 73 37 64C40 59 44 55 48 54Z" fill="#278a60" />
      {/* waving arm */}
      <g transform="translate(146 78)"><g className="xmas-wave"><path d="M0 0L22-28" stroke="#a51424" strokeWidth="17" strokeLinecap="round" /><path d="M20-26L25-32" stroke="#fff" strokeWidth="18" strokeLinecap="round" /><path d="M29-37L33-43" stroke="#1c6b4a" strokeWidth="13" strokeLinecap="round" /><path d="M25-41L23-46" stroke="#1c6b4a" strokeWidth="6" strokeLinecap="round" /></g></g>
      {/* Santa */}
      <path d="M96 122C90 86 104 62 130 62C156 62 170 88 165 122Z" fill="#d3202f" />
      <path d="M96 122C90 86 104 62 130 62C116 72 108 94 112 122Z" fill="#a51424" />
      <path d="M95 100C118 107 146 107 167 100V110C146 117 118 117 95 110Z" fill="#241a1a" /><rect x="138" y="99" width="16" height="15" rx="3" fill="none" stroke="#f3c44c" strokeWidth="4" />
      <circle cx="138" cy="46" r="18" fill="#f6cda9" />
      <path d="M118 40C112 66 124 90 146 88C164 85 166 66 158 53C152 59 143 58 138 52C132 47 126 42 118 40Z" fill="#fff" />
      <path d="M122 56C122 72 130 82 142 84M136 60C136 70 142 77 150 78" stroke="#d5e1ec" strokeWidth="2.200" strokeLinecap="round" fill="none" />
      <path d="M142 54C148 49 156 50 163 55C158 61 148 61 142 54Z" fill="#fff" stroke="#d5e1ec" strokeWidth="1" />
      <circle cx="157" cy="47" r="4.600" fill="#ee9b86" /><circle cx="145" cy="49" r="4" fill="#ee9b86" opacity=".55" />
      <circle cx="149" cy="41" r="2.200" fill="#22140c" /><path d="M144 36C147 33.500 151 33.500 153 35.500" stroke="#fff" strokeWidth="2.600" strokeLinecap="round" fill="none" />
      <path d="M118 34C116 14 130 5 143 9C152 13 157 22 157 31Z" fill="#d3202f" />
      <g transform="translate(128 14)"><g className="xmas-captail"><path d="M10-5C-6-14-26-10-36 4C-22 0-10 6-6 18Z" fill="#a51424" /><circle cx="-37" cy="5" r="7.500" fill="#fff" /></g></g>
      <path d="M119 35C131 29 145 28 157 31" stroke="#fff" strokeWidth="11" strokeLinecap="round" fill="none" />
      {/* sleigh */}
      <g fill="none" stroke="#d9a12e" strokeLinecap="round"><path d="M64 150L56 173M116 150V173M166 150L174 173" strokeWidth="5" /><path d="M14 174H204C238 174 250 146 232 134C222 129 215 140 223 146" strokeWidth="7" /><path d="M14 172H204" stroke="#ffe08a" strokeWidth="2" /></g>
      <path d="M14 62C2 58-3 74 7 82C20 94 20 154 66 154H168C204 154 222 129 217 97C215 86 202 85 200 96C198 109 184 115 160 113H94C70 111 54 97 46 74C40 59 26 55 14 62Z" fill="#c81e2e" />
      <path d="M22 108C28 134 40 154 66 154H168C196 154 212 138 216 116C206 134 190 140 166 140H70C46 140 32 128 22 108Z" fill="#8f1322" />
      <path d="M14 62C2 58-3 74 7 82M14 62C26 55 40 59 46 74C54 97 70 111 94 113H160C184 115 198 109 200 96C202 85 215 86 217 97" fill="none" stroke="#f3c44c" strokeWidth="5" strokeLinecap="round" />
      <path d="M62 132C74 122 86 122 96 132C106 142 118 142 128 132C138 122 150 122 162 132" fill="none" stroke="#f3c44c" strokeWidth="3" strokeLinecap="round" />
      {/* reins arm */}
      <path d="M126 82C134 98 150 100 172 92" stroke="#e33543" strokeWidth="17" strokeLinecap="round" fill="none" /><path d="M171 92L175 90.500" stroke="#fff" strokeWidth="19" strokeLinecap="round" /><circle cx="187" cy="87" r="8" fill="#1c6b4a" />
    </g>
  );
}

const rand = (i: number, salt: number) => (Math.abs(Math.sin(i * 127.1 + salt * 311.7)) * 43758.5453) % 1;

/**
 * Santa's sleigh crosses the screen once per browser session, on the first page load. Purely
 * decorative: it never takes clicks, and it is skipped when motion is turned down.
 */
export function SantaFlight() {
  const [flying, setFlying] = React.useState(false);
  React.useEffect(() => {
    if (!isFestive() || sessionStorage.getItem(SEEN)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !useSettingsStore.getState().animationsEnabled) return;
    sessionStorage.setItem(SEEN, "1");
    setFlying(true);
  }, []);
  if (!flying) return null;

  return (
    <div className="xmas-sky" aria-hidden="true">
      {Array.from({ length: 44 }, (_, i) => (
        <i key={i} className="xmas-flake" style={{ left: `${rand(i, 1) * 100}%`, width: 3 + rand(i, 2) * 5, height: 3 + rand(i, 2) * 5, animationDuration: `${3.5 + rand(i, 3) * 3.5}s`, animationDelay: `${-rand(i, 4) * 6}s` }} />
      ))}
      <div className="xmas-fly-x" onAnimationEnd={(e) => { if (e.animationName === "xmas-fly-x") setFlying(false); }}>
        <div className="xmas-fly-y">
          {Array.from({ length: 26 }, (_, i) => (
            <b key={i} className={i % 3 ? "xmas-spark" : "xmas-spark xmas-star"} style={{ left: `${1 + rand(i, 5) * 20}%`, top: `${48 + rand(i, 6) * 34}%`, animationDelay: `${-rand(i, 7) * 1.6}s`, ["--drift" as string]: `${10 + rand(i, 8) * 70}px` }} />
          ))}
          <svg viewBox="0 0 900 270" fill="none">
            {/* traces from the sleigh to the team, then the reins */}
            <path d="M232 214C300 206 340 196 372 184M428 176C480 178 520 174 560 166M616 158C668 160 706 156 744 146" stroke="#7d1420" strokeWidth="3" />
            <g transform="translate(16 64)"><Sleigh /></g>
            <Reindeer x={286} y={102} delay={-0.2} />
            <Reindeer x={474} y={84} delay={-0.42} />
            <Reindeer x={662} y={66} lead delay={0} />
            <path d="M205 150C280 176 340 170 398 160C460 166 530 154 586 142C650 148 720 136 774 124" stroke="#f3c44c" strokeWidth="2" opacity=".9" />
          </svg>
        </div>
      </div>
    </div>
  );
}
