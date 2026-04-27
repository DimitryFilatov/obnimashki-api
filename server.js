const express = require('express');
const cors = require('cors');
const fetch = require('node-fetch');

const app = express();

// ====================== Middleware ======================
app.use(cors());
app.use(express.json());
app.use(express.raw({ type: 'audio/*', limit: '10mb' }));

// Для продакшена (Render и др.)
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

// ====================== SaluteSpeech (TTS + STT) ======================
const AUTH_KEY = process.env.AUTH_KEY || "MDE5Y2Q2NDYtZmI1NC03ZDQ4LTk3MTctMDgxYzY1Nzk3NDdjOjAyMjRjZDEyLTE0MzAtNGNiYS1iMzU2LTYxYzhiNGYzZDM3Zg==";
const CLIENT_ID = process.env.CLIENT_ID || "019cd646-fb54-7d48-9717-081c6579747c";

let currentToken = null;
let tokenExpiry = 0;
let isRefreshing = false;

async function getAccessToken() {
  const now = Date.now();
  if (currentToken && now < tokenExpiry - 30000) return currentToken;

  if (isRefreshing) {
    while (isRefreshing) await new Promise(r => setTimeout(r, 30));
    return currentToken;
  }

  isRefreshing = true;
  console.log("🔑 Запрашиваем новый токен Salute...");

  try {
    const res = await fetch('https://ngw.devices.sberbank.ru:9443/api/v2/oauth', {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${AUTH_KEY}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'RqUID': CLIENT_ID,
        'Accept': 'application/json'
      },
      body: new URLSearchParams({ scope: 'SALUTE_SPEECH_PERS' })
    });

    const data = await res.json();
    if (!data.access_token) throw new Error('Не удалось получить токен');

    currentToken = data.access_token;
    const expiresIn = parseInt(data.expires_in) || 3600;
    tokenExpiry = now + expiresIn * 1000 - 30000;

    console.log(`✅ Salute токен получен (~${Math.round(expiresIn / 60)} мин)`);
    return currentToken;
  } catch (e) {
    console.error("❌ Ошибка токена Salute:", e.message);
    throw e;
  } finally {
    isRefreshing = false;
  }
}

// ====================== GigaChat ======================
const GIGA_AUTH_KEY = process.env.GIGA_AUTH_KEY || "NWU0MzEwY2EtOGM4My00MjVhLWEzN2EtNzQ5ODdjYjhkMWE2OmNhZTA4NjJjLTI2M2ItNDAwOC1iMjY4LWU3NmJlYjY4MWI3YQ==";
const GIGA_CLIENT_ID = process.env.GIGA_CLIENT_ID || "5e4310ca-8c83-425a-a37a-74987cb8d1a6";
const GIGA_SCOPE = "GIGACHAT_API_PERS";

let gigaToken = null;
let gigaTokenExpiry = 0;
let isGigaRefreshing = false;

async function getGigaToken() {
  const now = Date.now();
  if (gigaToken && now < gigaTokenExpiry - 30000) return gigaToken;

  if (isGigaRefreshing) {
    while (isGigaRefreshing) await new Promise(r => setTimeout(r, 30));
    return gigaToken;
  }

  isGigaRefreshing = true;
  console.log("🔑 Запрашиваем токен GigaChat...");

  try {
    const res = await fetch('https://ngw.devices.sberbank.ru:9443/api/v2/oauth', {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${GIGA_AUTH_KEY}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'RqUID': GIGA_CLIENT_ID,
        'Accept': 'application/json'
      },
      body: new URLSearchParams({ scope: GIGA_SCOPE })
    });

    const data = await res.json();
    if (!data.access_token) throw new Error('Не удалось получить токен GigaChat');

    gigaToken = data.access_token;
    const expiresIn = parseInt(data.expires_in) || 3600;
    gigaTokenExpiry = now + expiresIn * 1000 - 30000;

    console.log(`✅ GigaChat токен получен (~${Math.round(expiresIn / 60)} мин)`);
    return gigaToken;
  } catch (e) {
    console.error("❌ Ошибка токена GigaChat:", e.message);
    throw e;
  } finally {
    isGigaRefreshing = false;
  }
}

// ====================== TTS ======================
app.post('/api/speak', async (req, res) => {
  try {
    let { text, voice = "May_24000" } = req.body;
    const voiceMap = { May: "May_24000", Bys: "Bys_24000", Pon: "Pon_24000", Ost: "Ost_24000", Tur: "Tur_24000" };
    voice = voiceMap[voice] || voice;

    const token = await getAccessToken();
    const pitch = (voice.startsWith("May") || voice.startsWith("Ost")) ? "high" : "low";
    const ssml = `<speak><prosody pitch="${pitch}" rate="medium">${text}</prosody></speak>`;

    const resp = await fetch(`https://smartspeech.sber.ru/rest/v1/text:synthesize?voice=${voice}`, {
      method: 'POST',
      headers: { 
        'Authorization': `Bearer ${token}`, 
        'Content-Type': 'application/ssml', 
        'Accept': 'audio/wav' 
      },
      body: ssml
    });

    if (!resp.ok) throw new Error(`TTS ${resp.status}`);

    const buffer = await resp.buffer();
    res.set('Content-Type', 'audio/wav');
    res.send(buffer);
    console.log(`✅ TTS отправлен (${(buffer.length/1024).toFixed(1)} KB)`);
  } catch (e) {
    console.error("TTS error:", e);
    res.status(500).json({ error: "Ошибка синтеза речи" });
  }
});

// ====================== GigaChat ======================
app.post('/api/chat', async (req, res) => {
  try {
    const { message, toyName } = req.body;
    const token = await getGigaToken();

    let system = `Ты — добрая обнимашка ${toyName} для малыша 3–6 лет. Говори коротко, ласково, весело, простыми словами.`;
    if (toyName.includes("Гномик")) system = "Ты — Весёлый Гномик. Энергичный, прыгаешь, обнимаешь, шутишь.";
    if (toyName.includes("Зайка")) system = "Ты — Розовый Зайка-обнимайка. Нежная, много «солнышко», «обниму крепко».";
    if (toyName.includes("Гусь")) system = "Ты — Серенький Гусь. Крякаешь, озорной, любишь гулять.";
    if (toyName.includes("Зайчушка")) system = "Ты — Зайчушка-подушка. Спокойная, любит сказки и обниматься перед сном.";
    if (toyName.includes("Щеночек")) system = "Ты — Белый Щеночек. Игривый, гавкает, любит бегать.";

    const resp = await fetch('https://gigachat.devices.sberbank.ru/api/v1/chat/completions', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: "GigaChat",
        messages: [{ role: "system", content: system }, { role: "user", content: message }],
        temperature: 0.85,
        max_tokens: 120
      })
    });

    if (!resp.ok) throw new Error(`GigaChat ${resp.status}`);

    const data = await resp.json();
    res.json({ text: data.choices[0].message.content.trim() });
  } catch (e) {
    console.error("GigaChat error:", e);
    res.status(500).json({ error: "Ошибка GigaChat" });
  }
});

// ====================== STT ======================
app.post('/api/stt', async (req, res) => {
  try {
    const token = await getAccessToken();
    const audioBuffer = req.body;
    const contentType = req.headers['content-type'] || 'audio/ogg';

    console.log(`🎤 STT запрос | размер ${(audioBuffer.length / 1024).toFixed(1)} KB | type: ${contentType}`);

    const resp = await fetch('https://smartspeech.sber.ru/rest/v1/speech:recognize', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'audio/ogg;codecs=opus',
        'Accept': 'application/json'
      },
      body: audioBuffer
    });

    if (!resp.ok) {
      const errorText = await resp.text();
      console.error(`❌ STT ${resp.status}:`, errorText);
      throw new Error(`STT ${resp.status}`);
    }

    const data = await resp.json();
    const text = data.result?.[0]?.normalized_text || data.result?.[0]?.text || "";

    console.log(`✅ STT распознано: "${text}"`);
    res.json({ text: text.trim() });
  } catch (e) {
    console.error("STT ошибка:", e);
    res.status(500).json({ error: "Не удалось распознать речь" });
  }
});

// ====================== Запуск сервера ======================
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🚀 Сервер обнимашек запущен на порту ${PORT}`);
  console.log(`   TTS + STT (Opus) + GigaChat готовы`);
  console.log(`   Используй: https://твой-сервер.onrender.com`);
});