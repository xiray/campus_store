/* 主题辅助：页面 onShow 时同步深色模式 */
function useTheme(page) {
  const app = getApp();
  const theme = (app.globalData && app.globalData.theme) === 'dark' ? 'dark' : 'light';
  if (page.setData) page.setData({ theme, isDark: theme === 'dark' });
  if (app.applyChrome) app.applyChrome(theme);
  return theme;
}

module.exports = { useTheme };
