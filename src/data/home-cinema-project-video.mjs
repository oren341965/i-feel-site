export const homeCinemaProjectVideo = {
  title: 'חדר קולנוע ביתי חכם — מהתכנון ועד הקסם',
  description: 'סיור בחדר קולנוע של I FEEL: שליטה במערכות החדר ממסך אחד, תרחישי תאורה עם בקרי Siemens DALI/DMX, חיפויי קיר סופגי רעש, כורסאות חשמליות ROXON ומקרן EPSON.',
  source: '/assets/videos/home-cinema-project-2026-12.mp4',
  poster: '/assets/videos/home-cinema-project-2026-12.jpg',
  duration: 'PT1M27.8S',
  uploadDate: '2026-12-09',
};

export const homeCinemaProjectVideoSchema = {
  '@type': 'VideoObject',
  '@id': 'https://i-feel.co.il/audio-and-sound-systems/#home-cinema-project-video',
  name: homeCinemaProjectVideo.title,
  description: homeCinemaProjectVideo.description,
  thumbnailUrl: 'https://i-feel.co.il' + homeCinemaProjectVideo.poster,
  contentUrl: 'https://i-feel.co.il' + homeCinemaProjectVideo.source,
  uploadDate: homeCinemaProjectVideo.uploadDate,
  duration: homeCinemaProjectVideo.duration,
  inLanguage: 'he-IL',
  publisher: { '@id': 'https://i-feel.co.il/#business' },
};
