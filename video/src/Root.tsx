import React from 'react';
import { Composition } from 'remotion';
import { Daily, DailyProps } from './Daily';
import { Promo, PromoProps } from './Promo';

const defaults: DailyProps = {
  image: 'product.jpg',
  name: 'Anua Heartleaf 77 тоник',
  price: 68000,
  hook: 'Солонгост хамгийн их зарагдаж буй',
  category: 'ГОО САЙХАН',
  delivery: '7–14 хоногт хүргэнэ',
  site: 'arishopkorea.mn',
};

const promoDefaults: PromoProps = {
  handle: 'ARISHOPKOREA.MN',
  topTag: 'СОЛОНГОСООС',
  title: 'Өвөл',
  titleAccent: 'арьсаа хамгаал',
  sticker: 'ТОП',
  bigNumber: '5',
  pills: ['OLIVE YOUNG', 'ЖИНХЭНЭ'],
  items: ['Anua 77 тоник', 'Round Lab нарны тос', 'Torriden серум', 'COSRX снейл эссенс', 'Aestura крем'],
  badge: 'DM БИЧЭЭРЭЙ',
  ticker: ['АРИШОП', '7–14 ХОНОГТ ХҮРГЭНЭ', 'СОЛОНГОС БАРАА', 'QPAY', 'ARISHOPKOREA.MN'],
};

export const Root: React.FC = () => (
  <>
  <Composition
    id="Daily"
    component={Daily}
    durationInFrames={450}
    fps={30}
    width={1080}
    height={1920}
    defaultProps={defaults}
  />
  <Composition id="Promo" component={Promo} durationInFrames={450} fps={30} width={1080} height={1920} defaultProps={promoDefaults} />
  </>
);
