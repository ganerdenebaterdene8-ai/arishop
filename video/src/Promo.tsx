// АриШоп — "kinetic typography" Reels загвар (1080x1920, 15 сек).
// Арын дэвсгэрт эзний видео (HeyGen аватар эсвэл өөрөө бичсэн) эсвэл барааны зураг,
// дээр нь том гарчиг, хазгай наалт, аварга 3D тоо, дугаарласан жагсаалт, гүйдэг тууз.
import React from 'react';
import {
  AbsoluteFill, Img, OffthreadVideo, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig,
} from 'remotion';
import './fonts';

const display = "'Unbounded', sans-serif";
const body = "'Montserrat', sans-serif";
const C = { bg: '#0a0f1c', accent: '#f5a13a', accent2: '#ff7a1a', ink: '#1a0d00', white: '#f4f6fb', muted: '#ffffffb3' };

export type PromoProps = {
  handle: string;          // дээд зүүн: "ARISHOPKOREA.MN"
  topTag: string;          // дээд баруун шошго: "СОЛОНГОСООС"
  title: string;           // гарчгийн 1-р мөр (цагаан)
  titleAccent: string;     // гарчгийн 2-р мөр — эхний үг цагаан, сүүлийн үг өнгөтэй
  sticker: string;         // хазгай наалт: "ЭНЭ 7 ХОНОГ"
  bigNumber: string;       // аварга тоо: "5"
  pills: string[];         // жижиг шошгууд: ["ОЛИВ ЯНГ", "ТОП"]
  items: string[];         // жагсаалт (3–5)
  badge: string;           // доод товч: "DM БИЧЭЭРЭЙ"
  ticker: string[];        // гүйдэг тууз
  bgVideo?: string;        // public/ доторх видео, эсвэл URL
  bgImage?: string;        // видео байхгүй үед
};

const src = (s: string) => (/^https?:|^data:/.test(s) ? s : staticFile(s));
const ease = (f: number, fps: number, delay: number, damping = 14) => spring({ frame: f - delay, fps, config: { damping, stiffness: 140 } });

const Background: React.FC<{ bgVideo?: string; bgImage?: string }> = ({ bgVideo, bgImage }) => {
  const f = useCurrentFrame();
  const zoom = interpolate(f, [0, 450], [1.08, 1.18]);
  const media: React.CSSProperties = { width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${zoom})`, filter: 'saturate(0.85) brightness(0.75)' };
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      {bgVideo ? <OffthreadVideo src={src(bgVideo)} style={media} muted={false} /> : bgImage ? <Img src={src(bgImage)} style={{ ...media, filter: 'blur(6px) brightness(0.6)' }} /> : null}
      {/* өнгөт градиент давхарга (дээр хар → доор ногоовтор/улбар шар) */}
      <AbsoluteFill style={{ background: `linear-gradient(180deg, ${C.bg}f2 0%, ${C.bg}b3 35%, ${C.bg}80 60%, #2a1a05e6 100%)` }} />
      {/* цэгэн тор */}
      <AbsoluteFill style={{ backgroundImage: 'radial-gradient(#ffffff22 2px, transparent 2px)', backgroundSize: '36px 36px', opacity: 0.5 }} />
    </AbsoluteFill>
  );
};

const Pill: React.FC<{ text: string; filled?: boolean; dot?: boolean; style?: React.CSSProperties }> = ({ text, filled, dot, style }) => (
  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 14, padding: '14px 32px', borderRadius: 999, border: `3px solid ${filled ? C.white : '#ffffff55'}`,
    background: filled ? C.white : '#0a0f1c99', color: filled ? C.bg : C.white, fontFamily: display, fontWeight: 800, fontSize: 32, letterSpacing: 3, ...style }}>
    {dot ? <span style={{ width: 14, height: 14, borderRadius: 99, background: C.accent }} /> : null}{text}
  </div>
);

const Ticker: React.FC<{ items: string[] }> = ({ items }) => {
  const f = useCurrentFrame();
  const line = Array(6).fill(items.join('   •   ')).join('   •   ');
  return (
    <div style={{ position: 'absolute', left: 0, right: 0, bottom: 70, height: 70, overflow: 'hidden', borderTop: '2px solid #ffffff22', borderBottom: '2px solid #ffffff22', background: '#0a0f1ccc' }}>
      <div style={{ whiteSpace: 'nowrap', fontFamily: display, fontWeight: 800, fontSize: 30, letterSpacing: 4, color: '#ffffff88', lineHeight: '70px', transform: `translateX(${-f * 4}px)` }}>{line}</div>
    </div>
  );
};

export const Promo: React.FC<PromoProps> = (p) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const head = ease(f, fps, 0);
  const t1 = ease(f, fps, 6);
  const t2 = ease(f, fps, 14);
  const stk = ease(f, fps, 26, 9);
  const num = ease(f, fps, 34, 11);
  const numFloat = Math.sin(f / 18) * 8;
  const accentWords = p.titleAccent.split(' ');
  const last = accentWords.pop();
  const exit = interpolate(f, [420, 450], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill>
      <Background bgVideo={p.bgVideo} bgImage={p.bgImage} />
      <AbsoluteFill style={{ opacity: exit }}>
        {/* дээд мөр */}
        <div style={{ position: 'absolute', top: 120, left: 80, right: 80, display: 'flex', justifyContent: 'space-between', alignItems: 'center', opacity: head }}>
          <div style={{ fontFamily: display, fontWeight: 800, fontSize: 30, letterSpacing: 4, color: C.muted }}>
            <span style={{ color: C.accent }}>▲ </span>{p.handle}
          </div>
          <Pill text={p.topTag} dot style={{ fontSize: 26, padding: '10px 24px', borderColor: `${C.accent}99` }} />
        </div>

        {/* гарчиг */}
        <div style={{ position: 'absolute', top: 260, left: 70, right: 70, fontFamily: display, fontWeight: 900, lineHeight: 1.02, color: C.white }}>
          <div style={{ fontSize: 118, opacity: t1, transform: `translateY(${(1 - t1) * 60}px)`, background: `linear-gradient(180deg, ${C.white}, #c9cfdc)`, WebkitBackgroundClip: 'text', color: 'transparent' }}>{p.title}</div>
          <div style={{ fontSize: 118, opacity: t2, transform: `translateY(${(1 - t2) * 60}px)` }}>
            {accentWords.join(' ')} <span style={{ color: C.accent, textShadow: `0 0 40px ${C.accent2}66` }}>{last}</span>
          </div>
        </div>

        {/* аварга 3D тоо */}
        <div style={{ position: 'absolute', top: 560, right: 40, fontFamily: display, fontWeight: 900, fontSize: 760, lineHeight: 1, color: C.accent,
          transform: `translateY(${numFloat}px) scale(${0.4 + 0.6 * num}) rotate(${(1 - num) * -20}deg)`, opacity: num, transformOrigin: 'center',
          textShadow: Array.from({ length: 14 }).map((_, i) => `${i + 1}px ${i + 1}px 0 ${i < 7 ? '#c97a1f' : '#7a4a10'}`).join(', ') + `, 0 0 80px ${C.accent2}55` }}>
          {p.bigNumber}
        </div>

        {/* хазгай наалт */}
        <div style={{ position: 'absolute', top: 640, left: 80, transform: `rotate(-5deg) scale(${stk})`, transformOrigin: 'left center' }}>
          <div style={{ background: C.accent, color: C.ink, fontFamily: display, fontWeight: 900, fontSize: 92, padding: '18px 44px', borderRadius: 22,
            border: `6px solid ${C.ink}`, boxShadow: `10px 12px 0 ${C.ink}, inset 0 0 0 4px #ffffff55` }}>{p.sticker}</div>
        </div>

        {/* шошгууд */}
        <div style={{ position: 'absolute', top: 920, left: 80, display: 'flex', gap: 20 }}>
          {p.pills.map((t, i) => { const s = ease(f, fps, 48 + i * 6); return <div key={i} style={{ opacity: s, transform: `translateX(${(1 - s) * -60}px)` }}><Pill text={t} dot={i === 0} filled={i === 1} /></div>; })}
        </div>

        {/* жагсаалт */}
        <div style={{ position: 'absolute', top: 1020, left: 80, display: 'flex', flexDirection: 'column', gap: 18 }}>
          {p.items.slice(0, 5).map((t, i) => {
            const s = ease(f, fps, 70 + i * 22);
            return (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 22, padding: '14px 40px 14px 14px', borderRadius: 999, background: '#0a0f1cd9', border: '3px solid #ffffff33',
                opacity: s, transform: `translateX(${(1 - s) * -120}px)`, width: 'fit-content', maxWidth: 820 }}>
                <span style={{ width: 70, height: 70, borderRadius: 99, background: C.accent, color: C.ink, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: display, fontWeight: 900, fontSize: 30 }}>{String(i + 1).padStart(2, '0')}</span>
                <span style={{ fontFamily: body, fontWeight: 800, fontSize: 44, color: C.white, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t}</span>
              </div>
            );
          })}
        </div>

        {/* доод товч */}
        {(() => { const s = ease(f, fps, 70 + p.items.length * 22 + 20); return (
          <div style={{ position: 'absolute', bottom: 160, left: 80, opacity: s, transform: `scale(${0.8 + 0.2 * s})`, transformOrigin: 'left center' }}>
            <Pill text={p.badge} dot style={{ borderColor: C.accent, color: C.accent, fontSize: 36, padding: '18px 40px' }} />
          </div>); })()}

        <Ticker items={p.ticker} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
