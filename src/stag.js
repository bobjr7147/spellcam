// The Patronus: a galloping stag, drawn from scratch each frame.
const S = 300; // pixels per body length
const cv = document.createElement('canvas');
cv.width = 720; cv.height = 690;
const g = cv.getContext('2d');

function limb(points, widths) {
  // A tapered limb: quads between joints, with round joints.
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1], [bx, by] = points[i];
    const a = Math.atan2(by - ay, bx - ax) + Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
    const w0 = widths[i - 1] / 2, w1 = widths[i] / 2;
    g.beginPath();
    g.moveTo(ax + c * w0, ay + s * w0); g.lineTo(bx + c * w1, by + s * w1);
    g.lineTo(bx - c * w1, by - s * w1); g.lineTo(ax - c * w0, ay - s * w0);
    g.fill();
    g.beginPath(); g.arc(bx, by, w1, 0, 7); g.fill();
  }
}

function leg(x, y, phase, front) {
  const swing = Math.sin(phase), lift = Math.max(0, Math.cos(phase));
  const a = (front ? 0.1 : -0.05) + swing * 0.72;           // from straight down, + is forward
  const b = a + (front ? -lift * 1.25 : 0.25 - lift * 1.1); // the shin folds back as it lifts
  const c = b - lift * 0.5 - 0.1;
  const kx = x + Math.sin(a) * 0.27, ky = y + Math.cos(a) * 0.27;
  const hx = kx + Math.sin(b) * 0.27, hy = ky + Math.cos(b) * 0.27;
  const ex = hx + Math.sin(c) * 0.07, ey = hy + Math.cos(c) * 0.07;
  limb([[x, y], [kx, ky], [hx, hy], [ex, ey]], [front ? 0.13 : 0.19, 0.06, 0.035, 0.045]);
}

function antler(dx, dy, k) {
  g.beginPath();
  const m = (x, y) => g.moveTo(0.6 + (x + dx) * k, -0.68 + (y + dy) * k);
  const q = (a, b, x, y) => g.quadraticCurveTo(0.6 + (a + dx) * k, -0.68 + (b + dy) * k, 0.6 + (x + dx) * k, -0.68 + (y + dy) * k);
  m(0, 0); q(-0.3, -0.1, -0.27, -0.33); q(-0.25, -0.48, -0.08, -0.56);
  m(-0.06, -0.04); q(0.08, -0.07, 0.14, -0.19);
  m(-0.2, -0.13); q(-0.06, -0.2, 0.01, -0.35);
  m(-0.27, -0.3); q(-0.38, -0.38, -0.38, -0.5);
  m(-0.24, -0.43); q(-0.28, -0.52, -0.22, -0.62);
  g.stroke();
}

/** Returns a canvas with the stag facing right; its body centre is the canvas centre. */
export function stag(phase) {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, cv.width, cv.height);
  g.setTransform(S, 0, 0, S, cv.width / 2 - 20, cv.height / 2 + 75);
  g.rotate(Math.sin(phase + 0.6) * 0.06);
  g.lineCap = g.lineJoin = 'round';

  const fill = g.createLinearGradient(0, -0.7, 0, 0.3);
  fill.addColorStop(0, 'rgba(240,249,255,.97)');
  fill.addColorStop(0.5, 'rgba(165,208,255,.85)');
  fill.addColorStop(1, 'rgba(105,165,240,.6)');
  g.fillStyle = g.strokeStyle = '#fff'; // solid silhouette first, tinted below, so joints don't show
  g.beginPath(); // rump, back, neck, head, throat, chest, belly in one outline
  g.moveTo(-0.53, -0.06);
  g.bezierCurveTo(-0.52, -0.24, -0.33, -0.26, -0.16, -0.2);
  g.bezierCurveTo(0, -0.16, 0.12, -0.22, 0.24, -0.25);
  g.bezierCurveTo(0.38, -0.32, 0.42, -0.5, 0.51, -0.64);
  g.bezierCurveTo(0.56, -0.72, 0.66, -0.71, 0.71, -0.64);
  g.bezierCurveTo(0.78, -0.59, 0.85, -0.55, 0.875, -0.505);
  g.bezierCurveTo(0.88, -0.46, 0.83, -0.45, 0.79, -0.47);
  g.bezierCurveTo(0.72, -0.48, 0.67, -0.49, 0.64, -0.47);
  g.bezierCurveTo(0.56, -0.34, 0.54, -0.16, 0.46, 0.02);
  g.bezierCurveTo(0.4, 0.16, 0.26, 0.18, 0.12, 0.14);
  g.bezierCurveTo(-0.05, 0.1, -0.16, 0.06, -0.26, 0.1);
  g.bezierCurveTo(-0.42, 0.18, -0.54, 0.1, -0.53, -0.06);
  g.fill();
  g.beginPath(); g.ellipse(0.5, -0.66, 0.1, 0.035, 0.35, 0, 7); g.fill();           // ear
  g.beginPath(); g.ellipse(-0.56, -0.12, 0.09, 0.035, 0.5, 0, 7); g.fill();         // tail
  leg(0.34, 0.04, phase, true);
  leg(-0.4, 0, phase + Math.PI, false);
  g.lineWidth = 0.028; antler(0, 0, 1);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = fill; g.fillRect(-2, -2, 4, 4);

  // Far side, dimmer, tucked behind
  g.globalCompositeOperation = 'destination-over';
  g.fillStyle = g.strokeStyle = '#4a78b4';
  leg(0.3, 0.06, phase + 0.7, true);
  leg(-0.38, 0.04, phase + Math.PI + 0.7, false);
  g.lineWidth = 0.022; antler(0.05, 0.01, 0.94);

  g.globalCompositeOperation = 'source-over';
  g.fillStyle = 'rgba(30,70,130,.9)';
  g.beginPath(); g.arc(0.68, -0.6, 0.014, 0, 7); g.fill();
  return cv;
}
