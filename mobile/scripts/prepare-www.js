// Копирует веб-приложение из ../public в www/ для Capacitor.
const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, '..', '..', 'public');
const dst = path.join(__dirname, '..', 'www');
function copy(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const f of fs.readdirSync(from)) {
    const a = path.join(from, f), b = path.join(to, f);
    if (fs.statSync(a).isDirectory()) copy(a, b); else fs.copyFileSync(a, b);
  }
}
if (!fs.existsSync(src)) { console.error('Не найдена папка public:', src); process.exit(1); }
fs.rmSync(dst, { recursive: true, force: true });
copy(src, dst);
// sw.js не нужен внутри приложения: офлайн обеспечивает сама оболочка
fs.rmSync(path.join(dst, 'sw.js'), { force: true });
console.log('www готов:', dst);
