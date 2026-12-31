const { app, screen, BrowserWindow } = require('electron');
app.whenReady().then(() => {
  const d = screen.getPrimaryDisplay();
  console.log('DISPLAY', JSON.stringify({ size: d.size, workArea: d.workArea, scale: d.scaleFactor }));
  const win = new BrowserWindow({ width: 1440, height: 900, frame: false, show: false });
  win.setBounds({ x: 0, y: 0, width: 1440, height: 900 });
  console.log('CONTENT', JSON.stringify(win.getContentBounds()));
  win.destroy();
  app.quit();
});
