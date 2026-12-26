"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { isFestive } from "@/lib/iris/festive";
import { IrisLogo } from "./iris-logo";

const LINES = [
  "Teaching the elves to plié",
  "Feeding the reindeer",
  "Checking the list twice",
  "Untangling the fairy lights",
  "Polishing Rudolph's nose",
  "Gift-wrapping your tickets",
  "Shaking snow off the barre",
  "Asking Santa for fewer P0s",
];

/** Time to fly from off one edge to off the other. Matches xmas-cross in festive.css. */
const CROSSING_MS = 6500;
/** Same clamp as .xmas-team in festive.css. */
const teamWidth = () => Math.min(1080, Math.max(420, window.innerWidth * 0.68));

function Team({ className, ref }: { className?: string; ref?: React.Ref<HTMLDivElement> }) {
  return (
    <div ref={ref} className={cn("xmas-team", className)}>
      <div className="xmas-bob">
        <img src="/festive/team.webp" width={1400} height={440} alt="" loading="lazy" />
      </div>
    </div>
  );
}

const glow = (rgb: string) => {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const x = c.getContext("2d")!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, `rgba(${rgb},1)`);
  g.addColorStop(0.25, `rgba(${rgb},.65)`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return c;
};

/** Falling snow, plus gold dust streaming off the sleigh when a team is given. */
function Snow({ team, className }: { team?: React.RefObject<HTMLDivElement | null>; className?: string }) {
  const ref = React.useRef<HTMLCanvasElement>(null);
  React.useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx || !isFestive()) return;
    let w = 0, h = 0, raf = 0, last = performance.now();
    const size = () => {
      const d = Math.min(window.devicePixelRatio || 1, 2);
      w = cv.clientWidth; h = cv.clientHeight;
      cv.width = w * d; cv.height = h * d;
      ctx.setTransform(d, 0, 0, d, 0, 0);
    };
    size();
    window.addEventListener("resize", size);
    const flake = glow("236,244,255"), golds = [glow("255,205,96"), glow("255,238,190"), glow("255,166,64")];
    const flakes = Array.from({ length: Math.min(170, Math.round(w / 8)) }, () => ({ x: Math.random() * w, y: Math.random() * h, z: 0.25 + Math.random() ** 2, p: Math.random() * 6 }));
    let dust: { x: number; y: number; vx: number; vy: number; life: number; max: number; r: number; c: number }[] = [];
    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        f.y += (38 + 95 * f.z) * dt;
        f.x += (Math.sin(now / 900 + f.p) * 16 - 62 * f.z) * dt;
        if (f.y > h + 12) { f.y = -12; f.x = Math.random() * w * 1.2; }
        if (f.x < -12) f.x = w + 12;
        const r = 3 + 8 * f.z;
        ctx.globalAlpha = 0.35 + 0.5 * f.z;
        ctx.drawImage(flake, f.x - r / 2, f.y - r / 2, r, r);
      }
      // The inner box: it carries the vertical centring and the bobbing.
      const b = team?.current?.firstElementChild?.getBoundingClientRect();
      if (b && b.width && b.left < w) {
        for (let i = 0; i < 5; i++) {
          const max = 0.7 + Math.random() * 1.1;
          dust.push({ x: b.left + b.width * (0.09 + Math.random() * 0.2), y: b.top + b.height * (0.6 + Math.random() * 0.2), vx: -130 - Math.random() * 300, vy: -20 + Math.random() * 90, life: max, max, r: 3 + Math.random() ** 3 * 20, c: i % 3 });
        }
      }
      ctx.globalCompositeOperation = "lighter";
      dust = dust.filter((d) => (d.life -= dt) > 0);
      for (const d of dust) {
        d.x += d.vx * dt; d.y += d.vy * dt; d.vy += 45 * dt; d.vx *= 0.985;
        ctx.globalAlpha = (d.life / d.max) * (0.55 + 0.45 * Math.sin(now / 45 + d.r * 9));
        ctx.drawImage(golds[d.c], d.x - d.r / 2, d.y - d.r / 2, d.r, d.r);
      }
      ctx.globalCompositeOperation = "source-over";
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", size); };
  }, [team]);
  return <canvas ref={ref} className={className} aria-hidden="true" />;
}

/** Moonlit village that covers the normal loading screen. CSS keeps it hidden outside the season. */
export function FestiveScene({ team }: { team?: boolean }) {
  const [line, setLine] = React.useState(0);
  const teamRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!isFestive()) return;
    const next = () => setLine((l) => (l + 1 + Math.floor(Math.random() * (LINES.length - 1))) % LINES.length);
    next();
    const t = setInterval(next, 1500);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="xmas-scene" aria-hidden="true">
      <div className="xmas-aurora" />
      <div className="xmas-stars" />
      <div className="xmas-moon" />
      <div className="xmas-village xmas-village-far" />
      {team && <Team ref={teamRef} className="xmas-team-cross" />}
      <div className="xmas-village" />
      <div className="xmas-title">
        <IrisLogo size={72} />
        <strong>Dashing through the tickets</strong>
        <span key={line}>{LINES[line]}…</span>
      </div>
      {team && <Snow team={teamRef} className="xmas-snow" />}
    </div>
  );
}

/**
 * First page load of a session: the team flies on from where the loading screen has it, then
 * races off across the app as it appears. A click or key press skips ahead. Never blocks clicks
 * once the app shows.
 */
export function FestiveIntro({ onDone }: { onDone: () => void }) {
  const team = React.useRef<HTMLDivElement>(null);
  const [stage, setStage] = React.useState<"wait" | "ride" | "away">("wait");
  const [path] = React.useState(() => {
    const vw = window.innerWidth, width = teamWidth(), off = -(vw + width) / 2;
    // This opens on top of the loading screen, so carry on from where its team has got to.
    const left = document.querySelector(".xmas-team-cross")?.getBoundingClientRect().left;
    const from = left === undefined ? off : Math.max(off, left - (vw - width) / 2);
    const to = vw * 0.06;
    return { from, to, ms: Math.max(0, ((to - from) / (vw + width)) * CROSSING_MS) };
  });
  const done = React.useRef(onDone);
  React.useEffect(() => { done.current = onDone; });
  React.useLayoutEffect(() => {
    let live = true;
    const timers: ReturnType<typeof setTimeout>[] = [];
    // Animations, not CSS transitions: next-themes switches every transition off for a moment
    // when the saved theme is applied, which would drop the team at its destination mid-flight.
    const fly = (keyframes: Keyframe[], options: KeyframeAnimationOptions) => team.current?.animate(keyframes, { fill: "both", ...options });
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    fly([{ transform: `translateX(${path.from}px)` }], { duration: 0 });
    const away = () => {
      if (!live) return;
      const from = team.current ? getComputedStyle(team.current).transform : "none";
      fly([{ transform: from }, { transform: calm ? "translateX(calc(50vw + 62%))" : "translate(calc(50vw + 62%), -46vh) rotate(-13deg)" }], { duration: 2300, easing: "cubic-bezier(.4, .16, .8, .6)" });
      setStage("away");
      timers.push(setTimeout(() => done.current(), 2600));
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", away);
    };
    const ride = () => {
      if (!live) return;
      setStage("ride");
      fly([{ transform: `translateX(${path.from}px)` }, { transform: `translateX(${path.to}px)` }], { duration: path.ms });
      timers.push(setTimeout(away, path.ms));
    };
    // Wait for the picture, but not for long on a slow connection.
    const img = team.current?.querySelector("img");
    void Promise.race([img?.decode().catch(() => {}), new Promise((r) => timers.push(setTimeout(r, 2500)))]).then(ride);
    window.addEventListener("pointerdown", away, { once: true });
    window.addEventListener("keydown", away, { once: true });
    return () => { live = false; timers.forEach(clearTimeout); window.removeEventListener("pointerdown", away); window.removeEventListener("keydown", away); };
  }, [path]);
  return (
    <div className={cn("xmas-intro", `xmas-${stage}`)} role="status" aria-label="Loading IRIS">
      <FestiveScene />
      <Snow team={team} className="xmas-snow" />
      <Team ref={team} />
    </div>
  );
}
