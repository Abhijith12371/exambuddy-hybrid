// Study history in Firestore. Works offline thanks to the persistent cache;
// writes sync when the student is back online.
import { collection, addDoc, query, orderBy, limit, onSnapshot, serverTimestamp } from "firebase/firestore";
import { db, auth } from "./firebase.js";

export async function saveEntry({ kind, prompt, answer, source }) {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  // Don't await: offline writes resolve only after sync.
  addDoc(collection(db, "users", uid, "history"), {
    kind,
    prompt: prompt.slice(0, 500),
    answer: answer.slice(0, 4000),
    source,
    createdAt: serverTimestamp(),
  }).catch((e) => console.warn("history save failed", e));
}

export function watchHistory(cb) {
  const uid = auth.currentUser?.uid;
  if (!uid) return () => {};
  const q = query(collection(db, "users", uid, "history"), orderBy("createdAt", "desc"), limit(20));
  return onSnapshot(
    q,
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (e) => console.warn("history listen failed (check Firestore rules)", e)
  );
}
