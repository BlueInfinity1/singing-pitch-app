// Desktop flags come from the main process. Browser development uses the same
// opt-in environment variable through Vite; a desktop flag always takes priority.
export function getFeatureFlags() {
  return { ai: window.desktop ? window.desktop.features?.ai === true : __FEATHERSING_ENABLE_AI__ };
}
