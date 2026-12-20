const gp9VideoPlay = document.getElementById('gp9VideoPlay');
const gp9VideoFrame = document.getElementById('gp9VideoFrame');

gp9VideoPlay?.addEventListener('click', () => {
  const id = gp9VideoPlay.dataset.videoId;
  if (!gp9VideoFrame || !/^[A-Za-z0-9_-]{11}$/.test(id)) return;
  const frame = document.createElement('iframe');
  frame.src = 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&playsinline=1';
  frame.title = 'GP9, סרטון ההסבר של I FEEL';
  frame.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen';
  frame.allowFullscreen = true;
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  gp9VideoFrame.replaceChildren(frame);
  frame.focus();
});
