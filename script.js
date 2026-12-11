const MEDIA_DB_NAME = 'birthday-keepsakes-v1';
const MEDIA_STORE_NAME = 'photos';
const SETTINGS_STORE_NAME = 'settings';
const SONGS_STORAGE_KEY = 'birthday-spotify-songs-v1';

const spotifyForm = document.getElementById('spotify-form');
const spotifyUrl = document.getElementById('spotify-url');
const spotifyStatus = document.getElementById('spotify-status');
const spotifyList = document.getElementById('spotify-list');
const playerSlot = document.getElementById('player-slot');
const photoInput = document.getElementById('photo-input');
const galleryGrid = document.getElementById('gallery-grid');
const galleryCount = document.getElementById('gallery-count');
const galleryStatus = document.getElementById('gallery-status');
const mediaFolderButton = document.getElementById('media-folder-button');
const photoLightbox = document.getElementById('photo-lightbox');
const lightboxImage = document.getElementById('lightbox-image');
const lightboxCaption = document.getElementById('lightbox-caption');
const photoUrls = new Map();
let mediaDatabasePromise;
let mediaDirectoryHandle = null;
let lastSaveUsedMediaFolder = false;

function getSpotifyEmbedUrl(value) {
  const trimmed = value.trim();
  const uriMatch = trimmed.match(/^spotify:(track|album|playlist|episode|show):([A-Za-z0-9]+)$/);
  if (uriMatch) return `https://open.spotify.com/embed/${uriMatch[1]}/${uriMatch[2]}?utm_source=generator&theme=0`;

  try {
    const url = new URL(trimmed);
    const host = url.hostname.toLowerCase();
    if (host !== 'spotify.com' && !host.endsWith('.spotify.com')) return null;
    const match = url.pathname.match(/\/(?:intl-[^/]+\/)?(track|album|playlist|episode|show)\/([A-Za-z0-9]+)/);
    if (!match) return null;
    return `https://open.spotify.com/embed/${match[1]}/${match[2]}?utm_source=generator&theme=0`;
  } catch {
    return null;
  }
}

function getMediaDatabase() {
  if (!mediaDatabasePromise) {
    mediaDatabasePromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('Penyimpanan foto tidak didukung browser ini.'));
        return;
      }

      const request = indexedDB.open(MEDIA_DB_NAME, 2);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(MEDIA_STORE_NAME)) {
          request.result.createObjectStore(MEDIA_STORE_NAME, { keyPath: 'id' });
        }
        if (!request.result.objectStoreNames.contains(SETTINGS_STORE_NAME)) {
          request.result.createObjectStore(SETTINGS_STORE_NAME, { keyPath: 'key' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Penyimpanan foto tidak dapat dibuka.'));
    });
  }
  return mediaDatabasePromise;
}

async function saveMediaFolderHandle(handle) {
  const database = await getMediaDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(SETTINGS_STORE_NAME, 'readwrite');
    transaction.objectStore(SETTINGS_STORE_NAME).put({ key: 'media-folder', handle });
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error('Folder tidak dapat diingat browser.'));
  });
}

async function restoreMediaFolder() {
  try {
    const database = await getMediaDatabase();
    const setting = await new Promise((resolve, reject) => {
      const request = database.transaction(SETTINGS_STORE_NAME, 'readonly').objectStore(SETTINGS_STORE_NAME).get('media-folder');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    if (!setting?.handle) return;
    mediaDirectoryHandle = setting.handle;
    const permission = await mediaDirectoryHandle.queryPermission({ mode: 'readwrite' });
    mediaFolderButton.textContent = permission === 'granted' ? `Folder: ${mediaDirectoryHandle.name}` : 'Izinkan folder media';
    galleryStatus.textContent = permission === 'granted'
      ? `Folder ${mediaDirectoryHandle.name} terhubung. Foto baru akan disimpan di sana.`
      : `Folder ${mediaDirectoryHandle.name} pernah dipilih. Tekan tombol folder untuk mengizinkan akses lagi.`;
  } catch {
    galleryStatus.textContent = 'Pilih folder media agar foto juga tersimpan sebagai file di folder proyek.';
  }
}

mediaFolderButton.addEventListener('click', async () => {
  if (!window.showDirectoryPicker) {
    galleryStatus.textContent = 'Pemilihan folder memerlukan Chrome atau Edge dan halaman yang dibuka melalui server lokal.';
    return;
  }
  try {
    const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
    const permission = await handle.requestPermission({ mode: 'readwrite' });
    if (permission !== 'granted') {
      galleryStatus.textContent = 'Izin tulis folder belum diberikan. Foto tetap bisa disimpan di browser.';
      return;
    }
    mediaDirectoryHandle = handle;
    await saveMediaFolderHandle(handle);
    mediaFolderButton.textContent = `Folder: ${handle.name}`;
    galleryStatus.textContent = `Folder ${handle.name} terhubung. Foto baru akan disimpan di sana dan di browser.`;
  } catch (error) {
    if (error.name !== 'AbortError') galleryStatus.textContent = 'Folder belum berhasil dihubungkan. Coba pilih folder media lagi.';
  }
});

async function getSavedPhotos() {
  const database = await getMediaDatabase();
  return new Promise((resolve, reject) => {
    const request = database.transaction(MEDIA_STORE_NAME, 'readonly').objectStore(MEDIA_STORE_NAME).getAll();
    request.onsuccess = () => resolve(request.result.sort((first, second) => first.createdAt - second.createdAt));
    request.onerror = () => reject(request.error || new Error('Foto tersimpan tidak dapat dibaca.'));
  });
}

async function savePhotos(files) {
  const database = await getMediaDatabase();
  const folderFiles = [];
  lastSaveUsedMediaFolder = false;
  if (mediaDirectoryHandle) {
    try {
      const permission = await mediaDirectoryHandle.queryPermission({ mode: 'readwrite' });
      if (permission === 'granted') {
        for (const [index, file] of files.entries()) {
          const extension = file.name.match(/\.[a-z0-9]{1,8}$/i)?.[0] || '';
          const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '') || 'kenangan';
          const fileName = `${baseName}-${Date.now()}-${index + 1}${extension}`;
          const fileHandle = await mediaDirectoryHandle.getFileHandle(fileName, { create: true });
          const writable = await fileHandle.createWritable();
          await writable.write(file);
          await writable.close();
          folderFiles.push(fileName);
        }
        lastSaveUsedMediaFolder = true;
      }
    } catch {
      lastSaveUsedMediaFolder = false;
    }
  }
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(MEDIA_STORE_NAME, 'readwrite');
    const store = transaction.objectStore(MEDIA_STORE_NAME);
    files.forEach((file, index) => {
      store.add({
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        name: file.name,
        type: file.type,
        blob: file,
        folderFileName: folderFiles[index] || null,
        folderName: folderFiles[index] ? mediaDirectoryHandle.name : null,
        folderHandle: folderFiles[index] ? mediaDirectoryHandle : null,
        createdAt: Date.now()
      });
    });
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error('Foto gagal disimpan.'));
    transaction.onabort = () => reject(transaction.error || new Error('Penyimpanan foto dibatalkan.'));
  });
}

async function deleteSavedPhoto(photo) {
  if (photo.folderFileName) {
    const folderHandle = photo.folderHandle || (mediaDirectoryHandle?.name === photo.folderName ? mediaDirectoryHandle : null);
    if (!folderHandle) return false;
    const permission = await folderHandle.queryPermission({ mode: 'readwrite' });
    if (permission !== 'granted') return false;
    try {
      await folderHandle.removeEntry(photo.folderFileName);
    } catch (error) {
      if (error.name !== 'NotFoundError') return false;
    }
  }

  const database = await getMediaDatabase();
  await new Promise((resolve, reject) => {
    const transaction = database.transaction(MEDIA_STORE_NAME, 'readwrite');
    transaction.objectStore(MEDIA_STORE_NAME).delete(photo.id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error('Foto gagal dihapus.'));
  });
  return true;
}

function showEmptyGallery() {
  const card = document.createElement('div');
  card.className = 'photo-card';
  card.innerHTML = '<div class="photo-placeholder"><div><span aria-hidden="true">▧</span>Tambahkan foto kenangan kalian</div></div><span class="photo-caption">Kenangan kita</span>';
  galleryGrid.replaceChildren(card);
  galleryCount.textContent = 'Belum ada foto tersimpan';
}

async function renderGallery() {
  photoUrls.forEach((url) => URL.revokeObjectURL(url));
  photoUrls.clear();

  try {
    const photos = await getSavedPhotos();
    galleryGrid.replaceChildren();
    if (!photos.length) {
      showEmptyGallery();
      galleryStatus.textContent = mediaDirectoryHandle
        ? `Folder ${mediaDirectoryHandle.name} terhubung. Foto baru akan disimpan di sana.`
        : 'Foto yang ditambahkan akan tetap ada saat halaman dibuka lagi di browser dan perangkat ini.';
      return;
    }

    photos.forEach((photo, index) => {
      const url = URL.createObjectURL(photo.blob);
      photoUrls.set(photo.id, url);
      const captionText = photo.name.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' ') || `Kenangan ${index + 1}`;
      const card = document.createElement('article');
      card.className = 'photo-card';
      card.style.setProperty('--tilt', `${index % 2 ? 1 : -1}deg`);

      const openButton = document.createElement('button');
      openButton.type = 'button';
      openButton.className = 'photo-open';
      openButton.setAttribute('aria-label', `Lihat foto ${captionText}`);
      const image = document.createElement('img');
      image.src = url;
      image.alt = captionText;
      const caption = document.createElement('span');
      caption.className = 'photo-caption';
      caption.textContent = captionText;
      openButton.append(image, caption);
      openButton.addEventListener('click', () => {
        lightboxImage.src = url;
        lightboxImage.alt = captionText;
        lightboxCaption.textContent = captionText;
        photoLightbox.showModal();
      });

      const deleteButton = document.createElement('button');
      deleteButton.type = 'button';
      deleteButton.className = 'photo-delete';
      deleteButton.textContent = 'Hapus foto';
      deleteButton.setAttribute('aria-label', `Hapus foto ${captionText}`);
      deleteButton.addEventListener('click', async () => {
        if (!window.confirm(`Hapus foto "${captionText}" dari galeri?`)) return;
        try {
          const removed = await deleteSavedPhoto(photo);
          if (!removed) {
            galleryStatus.textContent = 'Pilih folder media yang sama dan izinkan akses sebelum menghapus foto ini.';
            return;
          }
          galleryStatus.textContent = 'Foto berhasil dihapus dari penyimpanan browser dan folder media.';
          await renderGallery();
        } catch (error) {
          galleryStatus.textContent = error.message;
        }
      });

      card.append(openButton, deleteButton);
      galleryGrid.append(card);
    });
    galleryCount.textContent = `${photos.length} foto tersimpan`;
    galleryStatus.textContent = mediaDirectoryHandle
      ? `Foto tersimpan di browser ini dan folder ${mediaDirectoryHandle.name}.`
      : 'Foto tersimpan di browser ini dan akan muncul lagi saat halaman dibuka kembali.';
  } catch (error) {
    showEmptyGallery();
    galleryStatus.textContent = `${error.message} Coba buka halaman lewat server lokal agar penyimpanan dapat digunakan.`;
  }
}

function readSavedSongs() {
  try {
    const songs = JSON.parse(localStorage.getItem(SONGS_STORAGE_KEY) || '[]');
    return Array.isArray(songs) ? songs.filter((song) => song && song.embedUrl && song.url) : [];
  } catch {
    return [];
  }
}

function writeSavedSongs(songs) {
  localStorage.setItem(SONGS_STORAGE_KEY, JSON.stringify(songs));
}

function resetPlayer() {
  playerSlot.innerHTML = '<div class="player-placeholder"><span class="music-symbol" aria-hidden="true">♫</span><strong>Masukkan lagu pilihanmu</strong><span>Pemutar Spotify akan muncul di sini.</span></div>';
}

function playSavedSong(song) {
  const frame = document.createElement('iframe');
  frame.className = 'spotify-frame';
  frame.src = song.embedUrl;
  frame.title = `Pemutar Spotify: ${song.label}`;
  frame.loading = 'lazy';
  frame.allow = 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture';
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  frame.height = song.embedUrl.includes('/track/') ? '152' : '352';
  playerSlot.replaceChildren(frame);
}

function renderSavedSongs() {
  const songs = readSavedSongs();
  spotifyList.replaceChildren();

  songs.forEach((song, index) => {
    const item = document.createElement('li');
    item.className = 'saved-song';
    const playButton = document.createElement('button');
    playButton.type = 'button';
    playButton.className = 'saved-song-play';
    const title = document.createElement('strong');
    title.textContent = song.label || `Lagu Spotify ${index + 1}`;
    const details = document.createElement('small');
    details.textContent = 'Tekan untuk memutar';
    playButton.append(title, details);
    playButton.addEventListener('click', () => {
      playSavedSong(song);
      spotifyStatus.textContent = `Memutar ${song.label || 'lagu pilihanmu'}. Tekan tombol putar di pemutar Spotify.`;
    });

    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.className = 'song-delete';
    deleteButton.textContent = 'Hapus';
    deleteButton.setAttribute('aria-label', `Hapus ${song.label || `lagu Spotify ${index + 1}`}`);
    deleteButton.addEventListener('click', () => {
      const remainingSongs = readSavedSongs().filter((savedSong) => savedSong.embedUrl !== song.embedUrl);
      try {
        writeSavedSongs(remainingSongs);
        renderSavedSongs();
        if (!remainingSongs.length) resetPlayer();
        spotifyStatus.textContent = 'Lagu dihapus dari daftar tersimpan.';
      } catch {
        spotifyStatus.textContent = 'Lagu gagal dihapus dari penyimpanan browser.';
      }
    });

    item.append(playButton, deleteButton);
    spotifyList.append(item);
  });

  if (songs.length) playSavedSong(songs[0]);
}

spotifyForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const embedUrl = getSpotifyEmbedUrl(spotifyUrl.value);
  if (!embedUrl) {
    spotifyStatus.textContent = 'Tautannya belum dikenali. Gunakan tautan lagu, album, atau playlist dari Spotify.';
    return;
  }

  const [type, id] = new URL(embedUrl).pathname.split('/').filter(Boolean).slice(1);
  const song = { url: spotifyUrl.value.trim(), embedUrl, label: `${type[0].toUpperCase()}${type.slice(1)} Spotify · ${id.slice(0, 7)}` };
  const songs = readSavedSongs().filter((savedSong) => savedSong.embedUrl !== embedUrl);
  songs.unshift(song);
  try {
    writeSavedSongs(songs);
    renderSavedSongs();
    spotifyUrl.value = '';
    spotifyStatus.textContent = 'Lagu tersimpan. Pemutar Spotify siap, tekan tombol putar di dalamnya.';
  } catch {
    playSavedSong(song);
    spotifyStatus.textContent = 'Lagu bisa diputar, tetapi browser tidak mengizinkan penyimpanan tautan.';
  }
});

photoInput.addEventListener('change', async () => {
  const files = Array.from(photoInput.files || []).filter((file) => file.type.startsWith('image/'));
  if (!files.length) return;

  photoInput.disabled = true;
  galleryStatus.textContent = `Menyimpan ${files.length} foto...`;
  try {
    await savePhotos(files);
    galleryStatus.textContent = lastSaveUsedMediaFolder
      ? `${files.length} foto tersimpan di browser dan folder ${mediaDirectoryHandle.name}.`
      : `${files.length} foto tersimpan di browser ini. Hubungkan folder media untuk menyimpan salinan file di proyek.`;
    await renderGallery();
  } catch (error) {
    galleryStatus.textContent = `${error.message} Coba gunakan gambar yang lebih kecil atau buka halaman lewat server lokal.`;
  } finally {
    photoInput.value = '';
    photoInput.disabled = false;
  }
});

document.getElementById('close-lightbox').addEventListener('click', () => photoLightbox.close());
photoLightbox.addEventListener('click', (event) => {
  if (event.target === photoLightbox) photoLightbox.close();
});

const envelopeButton = document.getElementById('envelope-button');
const letterMessage = document.getElementById('letter-message');
const envelopeLabel = document.getElementById('envelope-label');
envelopeButton.addEventListener('click', () => {
  const isOpen = envelopeButton.classList.toggle('is-open');
  envelopeButton.setAttribute('aria-expanded', String(isOpen));
  envelopeButton.setAttribute('aria-label', isOpen ? 'Tutup amplop surat' : 'Buka amplop surat');
  letterMessage.classList.toggle('is-visible', isOpen);
  letterMessage.setAttribute('aria-hidden', String(!isOpen));
  envelopeLabel.textContent = isOpen ? 'Suratnya sudah terbuka ♡' : 'Ketuk amplop untuk membuka';
});

const capsuleMessages = [
  'Salah satu kenangan favoritku adalah saat kita bisa tertawa lama hanya karena hal kecil. Aku ingin punya lebih banyak hari seperti itu bersamamu.',
  'Aku berjanji untuk terus mendengarkan ceritamu, merayakan hal-hal kecilmu, dan tetap memilih kita bahkan di hari yang biasa saja.',
  'Misi kita berikutnya: pilih satu tempat yang belum pernah kita datangi, pesan makanan paling menarik di sana, lalu bikin kenangan baru.'
];
const capsuleTabs = Array.from(document.querySelectorAll('.capsule-tab'));
const capsuleNote = document.getElementById('capsule-note');
const noteText = document.getElementById('note-text');
const noteNumber = document.getElementById('note-number');

capsuleTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    const index = Number(tab.dataset.index);
    capsuleTabs.forEach((item) => item.setAttribute('aria-selected', String(item === tab)));
    capsuleNote.setAttribute('aria-labelledby', tab.id);
    noteNumber.textContent = `0${index + 1}`;
    capsuleNote.classList.remove('capsule-note');
    void capsuleNote.offsetWidth;
    capsuleNote.classList.add('capsule-note');
    noteText.textContent = capsuleMessages[index];
  });
});

renderGallery();
renderSavedSongs();
restoreMediaFolder();