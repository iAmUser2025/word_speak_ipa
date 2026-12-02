/* 单词卡 PWA service worker —— 首次联网缓存，之后离线可用 */
var CACHE = 'wordcards-v14';
var ASSETS = [
  './index.html',
  './cards.html',
  './cards.css',
  './wc-core.js',
  './wc-theme.js',
  './wc-voice.js',
  './wc-render.js',
  './wc-interact.js',
  './wc-settings.js',
  './wc-sync.js',
  './cards.js',
  './fold.js',
  './libs/html2canvas.min.js',
  './manifest.webmanifest',
  './silent.wav',
  './vocab.json',
  './examples.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-64.png'
];

self.addEventListener('install', function(e){
  e.waitUntil(
    caches.open(CACHE).then(function(c){ return c.addAll(ASSETS); })
      .then(function(){ return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function(e){
  e.waitUntil(
    caches.keys().then(function(keys){
      return Promise.all(keys.map(function(k){ if(k!==CACHE) return caches.delete(k); }));
    }).then(function(){ return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function(e){
  var req = e.request;
  if(req.method !== 'GET') return;
  // 只处理同源请求
  var url = new URL(req.url);
  if(url.origin !== self.location.origin) return;

  e.respondWith(
    caches.match(req).then(function(hit){
      if(hit) return hit;
      return fetch(req).then(function(res){
        // 顺手缓存新拿到的同源资源（如 favicon 等）
        if(res && res.status === 200 && res.type === 'basic'){
          var copy = res.clone();
          caches.open(CACHE).then(function(c){ c.put(req, copy); });
        }
        return res;
      }).catch(function(){
        // 离线且未缓存：导航请求回落到首页
        if(req.mode === 'navigate') return caches.match('./cards.html');
      });
    })
  );
});
