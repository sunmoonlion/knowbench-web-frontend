// 身份确认前只跟随系统。旧设备上的共享键仅供用户主动预览。
export const PREFERENCES_KEY = 'sunmoon.preferences'
export const PREFERENCES_BOOT_SCRIPT = `(function(){try{document.documentElement.classList.toggle('dark',matchMedia('(prefers-color-scheme: dark)').matches)}catch(e){}})()`
