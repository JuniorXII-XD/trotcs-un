// CSS-pixel viewport test, not physical-device emulation.
const frame = document.getElementById('qaFrame');
document.getElementById('viewportSelect').addEventListener('change', event => {
  const [width, height] = event.target.value.split(',').map(Number);
  frame.width = String(width);
  frame.height = String(height);
});
document.getElementById('pageSelect').addEventListener('change', event => { frame.src = '../' + event.target.value; });
