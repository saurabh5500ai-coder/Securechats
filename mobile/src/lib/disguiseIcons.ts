// Preview images for the presets in disguises.json (require() needs static paths).
// If you add a preset, add its icon here too; unknown ids fall back to the default icon.
export const disguiseIcons: Record<string, number> = {
  default: require('../../assets/icon.png'),
  calculator: require('../../assets/disguises/calculator.png'),
  notes: require('../../assets/disguises/notes.png'),
  weather: require('../../assets/disguises/weather.png'),
  clock: require('../../assets/disguises/clock.png'),
};
