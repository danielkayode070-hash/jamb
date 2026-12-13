// Where the Laravel API lives. Change this when you deploy.
// config.js
const API_BASE_URL = "http://127.0.0.1:8000/api";

// Laravel Reverb (WebSocket) settings used by Study With Friends and the live leaderboard.
// This file holds only public connection details. Never put secrets here.
window.REVERB = {
  key: "",            // REVERB_APP_KEY. While empty, the page falls back to polling the API.
  host: location.hostname,
  port: 8080,
  scheme: "http",     // "https" in production
};