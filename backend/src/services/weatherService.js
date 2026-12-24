const DEWAS_LAT = 22.9676;
const DEWAS_LON = 76.0534;
const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const FETCH_TIMEOUT_MS = 3500;

let cachedWeather = null;

const WEATHER_LABELS = {
    0: "Clear sky",
    1: "Mainly clear",
    2: "Partly cloudy",
    3: "Overcast",
    45: "Foggy",
    48: "Foggy",
    51: "Light drizzle",
    53: "Drizzle",
    55: "Heavy drizzle",
    61: "Light rain",
    63: "Rain",
    65: "Heavy rain",
    80: "Rain showers",
    95: "Thunderstorm",
};

const describeWeatherCode = (code) => WEATHER_LABELS[code] || "Mild weather";

/**
 * Fetches current temperature and condition for Dewas, MP via Open-Meteo (free, no API key).
 * Cached in memory for 15 minutes; returns null gracefully on failure.
 */
export const getDewasWeatherSummary = async () => {
    const now = Date.now();
    if (cachedWeather && now - cachedWeather.fetchedAt < CACHE_TTL_MS) {
        return cachedWeather.summary;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
        const url =
            `https://api.open-meteo.com/v1/forecast?latitude=${DEWAS_LAT}&longitude=${DEWAS_LON}` +
            `&current=temperature_2m,weather_code&timezone=Asia%2FKolkata`;

        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) {
            throw new Error(`Open-Meteo HTTP ${response.status}`);
        }

        const data = await response.json();
        const temp = data?.current?.temperature_2m;
        const code = data?.current?.weather_code;
        if (typeof temp !== "number") {
            return cachedWeather?.summary || null;
        }

        const condition = describeWeatherCode(code);
        const summary = `${Math.round(temp)}°C, ${condition} in Dewas, MP`;
        cachedWeather = { summary, temperatureC: temp, condition, fetchedAt: now };

        console.log(`[weatherService] Cached weather: ${summary}`);
        return summary;
    } catch (error) {
        console.warn(`[weatherService] Fetch failed: ${error.message}`);
        return cachedWeather?.summary || null;
    } finally {
        clearTimeout(timer);
    }
};
