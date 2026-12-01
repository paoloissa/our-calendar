// Firebase web config (public by design; access is locked by Firestore rules).
self.APP_CONFIG = {
  firebase: {
    apiKey: "AIzaSyCILiTwitFZpeklQerWfaUHt1T1jTpchSg",
    authDomain: "our-calendar-28241.firebaseapp.com",
    projectId: "our-calendar-28241",
    storageBucket: "our-calendar-28241.firebasestorage.app",
    messagingSenderId: "304960103713",
    appId: "1:304960103713:web:fbacf83336166684030a60"
  },
  vapidKey: "BC1R54TlLah4gCpJpzQJL1DK8RmunKXFCDvc-5OTaQwT_2M_4Ph7IzdNyk3jv4bTy10RjUUVdyiPGGsbROIcKzM",
  // SHA-256 of each sign-in email → "a" (blue) or "b" (orange). Hashed so the emails aren't public.
  people: {
    "e7c9e4373c6fa8afd29f824049be4fbefa3a5666fe3fa9e77d023d8edce7be73": "a",
    "86681076c56f06bcd6e23739546b33cc6d728eb6d47597d4f19a9c79e9e398b0": "b"
  }
};
