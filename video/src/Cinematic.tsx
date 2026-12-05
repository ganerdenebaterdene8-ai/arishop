// АриШоп — "кино мэт" бүтээгдэхүүний видео (1080x1920, 15 сек). Бүрэн үнэгүй, кодоор.
// Арын дэвсгэргүй барааны зураг (scripts/cutout.py) агаарт хөвж, 3D мэт эргэлдэнэ;
// гэрлийн туяа, тоос, бүдэг чулуунууд, гэрлийн гялбаа, камер аажмаар ойртоно.
import React from 'react';
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig, Easing, random } from 'remotion';
import '@fontsource/unbounded/cyrillic-900.css';
import '@fontsource/unbounded/cyrillic-ext-900.css';
import '@fontsource/unbounded/latin-900.css';
import '@fontsource/montserrat/cyrillic-600.css';
import '@fontsource/montserrat/cyrillic-ext-600.css';
import '@fontsource/montserrat/latin-600.css';
import '@fontsource/montserrat/cyrillic-800.css';
import '@fontsource/montserrat/cyrillic-ext-800.css';
import '@fontsource/montserrat/latin-800.css';

const display = "'Unbounded', sans-serif";
const body = "'Montserrat', sans-serif";
const C = { bg0: '#05070d', bg1: '#141a2b', warm: '#f5a13a', warm2: '#ff7a1a', white: '#f4f6fb' };

export type CinematicProps = {
  cutout: string;          // ил тод PNG (public/ доторх эсвэл URL)
  name: string;
  price: number;
  priceText?: string | null; // үнэ хуучирсан бол "Үнэ: DM-ээр"
  tagline: string;         // жишээ: "Солонгосоос шууд"
  site: string;
};

const src = (s: string) => (/^https?:|^data:/.test(s) ? s : staticFile(s));
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

// Бүдэг хөвөгч "чулуу" — жигд бус олон өнцөгт, гүний дагуу бүдгэрсэн
const Rock: React.FC<{ seed: number; f: number }> = ({ seed, f }) => {
  const r = (k: string) => random(`${seed}-${k}`);
  const depth = 0.3 + r('d') * 0.9;               // 0.3 (хол) — 1.2 (ойр)
  const size = 50 + 150 * depth;
  // Барааг болон текстийг халхлахгүй — зөвхөн хоёр захад
  const left = r('side') < 0.5;
  const x = left ? -60 + r('x') * 300 : 840 + r('x') * 300;
  const y = 150 + r('y') * 1650;
  const drift = f * (0.15 + 0.35 * depth);
  const rot = r('r') * 360 + f * (r('rs') - 0.5) * 0.6;
  const pts = Array.from({ length: 9 }, (_, i) => {
    const a = (i / 9) * Math.PI * 2;
    const rad = 40 + 12 * r(`p${i}`);
    return `${50 + rad * Math.cos(a)}% ${50 + rad * Math.sin(a)}%`;
  }).join(', ');
  return (
    <div style={{
      position: 'absolute', left: x - size / 2, top: y - size / 2 - drift, width: size, height: size,
      transform: `rotate(${rot}deg)`, clipPath: `polygon(${pts})`,
      background: `radial-gradient(circle at ${left ? 75 : 25}% 30%, #c9a27a 0%, #6b6f7a 18%, #2a2d35 55%, #0b0c10 100%)`,
      filter: `blur(${depth < 0.6 ? 6 - depth * 6 : depth > 1 ? (depth - 1) * 14 : 0}px) brightness(${0.5 + depth * 0.5})`,
      opacity: 0.35 + depth * 0.5,
    }} />
  );
};

const Dust: React.FC<{ f: number }> = ({ f }) => (
  <>
    {Array.from({ length: 70 }).map((_, i) => {
      const r = (k: string) => random(`dust-${i}-${k}`);
      const x = (r('x') * 1080 + Math.sin(f / 40 + i) * 20);
      const y = ((r('y') * 1920 - f * (0.6 + r('s') * 1.6)) % 1920 + 1920) % 1920;
      const s = 2 + r('z') * 7;
      return <div key={i} style={{ position: 'absolute', left: x, top: y, width: s, height: s, borderRadius: 99,
        background: r('c') > 0.7 ? C.warm : '#ffffff', opacity: 0.15 + r('o') * 0.5, filter: `blur(${s > 6 ? 2 : 0}px)` }} />;
    })}
  </>
);

export const Cinematic: React.FC<CinematicProps> = (p) => {
  const f = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const cam = interpolate(f, [0, durationInFrames], [1.0, 1.12]);
  const intro = interpolate(f, [0, 30], [0, 1], { extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });
  const prod = spring({ frame: f - 10, fps, config: { damping: 18, stiffness: 60 } });
  const floatY = Math.sin(f / 26) * 22;
  const rotY = Math.sin(f / 45) * 18;              // 3D мэт эргэлт
  const rotX = Math.cos(f / 60) * 5;
  const rays = f * 0.15;
  const flare = interpolate(f, [70, 110], [-0.4, 1.4], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const nameIn = spring({ frame: f - 120, fps, config: { damping: 20 } });
  const priceIn = spring({ frame: f - 190, fps, config: { damping: 14 } });
  const ctaIn = spring({ frame: f - 330, fps, config: { damping: 16 } });
  const outro = interpolate(f, [durationInFrames - 15, durationInFrames], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill style={{ background: `radial-gradient(ellipse at 50% 40%, ${C.bg1} 0%, ${C.bg0} 70%)`, overflow: 'hidden' }}>
      <AbsoluteFill style={{ transform: `scale(${cam})`, opacity: intro * outro }}>
        {/* гэрлийн туяа (volumetric) */}
        <div style={{ position: 'absolute', left: '50%', top: -300, width: 2400, height: 2400, marginLeft: -1200,
          background: `repeating-conic-gradient(from ${rays}deg at 50% 0%, #ffd9a01c 0deg 4deg, transparent 4deg 13deg)`,
          maskImage: 'radial-gradient(ellipse at 50% 0%, black 0%, transparent 60%)', WebkitMaskImage: 'radial-gradient(ellipse at 50% 0%, black 0%, transparent 60%)' }} />
        {/* хол чулуунууд */}
        {Array.from({ length: 10 }).map((_, i) => <Rock key={i} seed={i} f={f} />)}
        {/* бараан доорх гэрэл */}
        <div style={{ position: 'absolute', left: 140, right: 140, top: 1180, height: 260, borderRadius: '50%',
          background: `radial-gradient(ellipse, ${C.warm}55 0%, transparent 70%)`, filter: 'blur(30px)', opacity: prod }} />
        {/* бараа — 3D мэт хөвж эргэлдэнэ */}
        <div style={{ position: 'absolute', left: 0, right: 0, top: 330, height: 900, display: 'flex', justifyContent: 'center', alignItems: 'center',
          perspective: 1400, transform: `translateY(${(1 - prod) * 300 + floatY}px)`, opacity: prod }}>
          <div style={{ position: 'relative', height: '100%', width: 800, display: 'flex', justifyContent: 'center', alignItems: 'center',
            transform: `rotateY(${rotY}deg) rotateX(${rotX}deg) scale(${0.8 + 0.2 * prod})`, transformStyle: 'preserve-3d' }}>
            <div style={{ position: 'relative', display: 'inline-block', lineHeight: 0 }}>
              <Img src={src(p.cutout)} style={{ display: 'block', maxWidth: 800, maxHeight: 900, objectFit: 'contain',
                filter: `drop-shadow(0 40px 50px #000c) drop-shadow(0 0 30px ${C.warm}55)` }} />
              {/* гэрлийн гялбаа зөвхөн бараан дээгүүр өнгөрнө */}
              <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', mixBlendMode: 'screen',
                background: `linear-gradient(105deg, transparent ${flare * 100 - 12}%, #ffffffaa ${flare * 100}%, transparent ${flare * 100 + 12}%)`,
                WebkitMaskImage: `url(${src(p.cutout)})`, maskImage: `url(${src(p.cutout)})`,
                WebkitMaskSize: '100% 100%', maskSize: '100% 100%', WebkitMaskRepeat: 'no-repeat', maskRepeat: 'no-repeat' }} />
            </div>
          </div>
        </div>
        {/* ойрын тоос */}
        <Dust f={f} />
        {/* ойрын бүдэг чулуу (гүн мэдрэмж) */}
        {[11, 12].map((s) => <Rock key={s} seed={s} f={f} />)}
      </AbsoluteFill>

      {/* текст — зөөлөн, тансаг */}
      <AbsoluteFill style={{ opacity: outro }}>
        <div style={{ position: 'absolute', top: 130, left: 0, right: 0, textAlign: 'center', fontFamily: body, fontWeight: 600, fontSize: 30, letterSpacing: 12, color: '#ffffff99', opacity: intro }}>
          ARISHOP <span style={{ color: C.warm }}>·</span> {p.tagline.toUpperCase()}
        </div>
        <div style={{ position: 'absolute', top: 1330, left: 70, right: 70, textAlign: 'center', fontFamily: body, fontWeight: 800, fontSize: 62, lineHeight: 1.15, color: C.white,
          opacity: nameIn, transform: `translateY(${(1 - nameIn) * 40}px)`, letterSpacing: 1, textShadow: '0 4px 30px #000' }}>
          {p.name}
        </div>
        <div style={{ position: 'absolute', top: 1500, left: 0, right: 0, textAlign: 'center', fontFamily: display, fontWeight: 900,
          fontSize: p.priceText ? 80 : 120, color: C.warm, opacity: priceIn, transform: `scale(${0.85 + 0.15 * priceIn})`, textShadow: `0 0 50px ${C.warm2}88` }}>
          {p.priceText ? p.priceText : `${fmt(p.price)}₮`}
        </div>
        <div style={{ position: 'absolute', bottom: 130, left: 0, right: 0, display: 'flex', justifyContent: 'center', opacity: ctaIn, transform: `translateY(${(1 - ctaIn) * 30}px)` }}>
          <div style={{ border: `2px solid ${C.warm}`, borderRadius: 999, padding: '20px 54px', fontFamily: body, fontWeight: 800, fontSize: 40, color: C.white, background: '#05070dcc', letterSpacing: 2 }}>
            {p.site} · DM бичээрэй
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
