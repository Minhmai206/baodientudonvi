const firebaseConfig = {
  apiKey: "AIzaSyDcUZoVHrKw8W7Eil8hhwa5v33uByO3TWo",
  authDomain: "baoquandoi-aa603.firebaseapp.com",
  databaseURL: "https://baoquandoi-aa603-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "baoquandoi-aa603",
  storageBucket: "baoquandoi-aa603.firebasestorage.app",
  messagingSenderId: "460373885866",
  appId: "1:460373885866:web:8c6de78e840b0b0683a1d3"
};

if (!firebase.apps.length) {
  firebase.initializeApp(firebaseConfig);
}

const db = firebase.database();
