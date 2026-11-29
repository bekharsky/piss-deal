const artwork = new URL('../../art/senate-square.png', import.meta.url);
let background;

function loadArtwork() {
  if (background) return background;
  const image = new Image();
  image.src = artwork.href;
  background = image.decode().then(() => image, error => {
    background = null;
    throw error;
  });
  return background;
}

export async function createScoreCardFile({ nickname, score }) {
  const image = await loadArtwork();
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, -54, 1200, 630);

  ctx.fillStyle = '#26221d';
  ctx.beginPath();
  ctx.moveTo(0, 448);
  ctx.lineTo(1200, 463);
  ctx.lineTo(1200, 630);
  ctx.lineTo(0, 630);
  ctx.fill();
  ctx.fillStyle = '#b03225';
  ctx.fillRect(40, 32, 232, 62);

  const label = (text, x, y, size, color, maxWidth) => {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.fillStyle = color;
    ctx.fillText(text, x, y, maxWidth);
  };
  label('PISS DEAL', 55, 77, 42, '#fff0cb', 202);
  label('Bad Bad Boy needs you.', 44, 527, 46, '#fff0cb', 565);
  label('Find Joulupukki’s 6 sleigh parts.', 44, 583, 32, '#ffce75', 565);
  ctx.textAlign = 'right';
  label(nickname, 1156, 512, 37, '#fff0cb', 495);
  label(`${score.toLocaleString()} POINTS`, 1156, 590, 65, '#ffce75', 495);

  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Could not render score card');
  return new File([blob], 'piss-deal-score.png', { type: 'image/png' });
}
