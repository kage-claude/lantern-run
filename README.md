# Lantern Run

A small, original browser platformer. You play a lantern spirit lighting beacons across five levels on a world map.

The sky follows the real local time where you play: sunrise, day, sunset and night. When you set a place, live weather from [Open-Meteo](https://open-meteo.com/) shows up in the game, so snow, rain, fog, clouds or storms outside appear in the world too.

## Play

Open `index.html` through any web server, or visit the GitHub Pages site.

- Arrow keys or A/D: move
- Z, Space or W: jump (hold for a higher jump)
- X or Shift: run
- Enter: start a level from the map, Esc: back to the map, R: restart

## Privacy

Weather is only fetched after you press "Use my location" or type a city. The position is rounded to about 1 km before it is sent to Open-Meteo. Progress and settings stay in your browser's local storage.

## Credits

Weather data by Open-Meteo.com (CC BY 4.0). Movement values were studied from how classic 16-bit platformers handle speed, jump and gravity.
