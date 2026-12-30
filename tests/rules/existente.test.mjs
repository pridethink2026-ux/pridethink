/*
  Pruebas de lo que YA funcionaba (para comprobar que un cambio de reglas
  no lo rompe): publicar, comentar, chatear y Momentos, armados igual que
  la app (Feed.jsx, chatMessages.js y moments.js, con limits/{uid}, punto
  107 parte 5A), y también sin limits (la app de antes).
*/
import { after, before, describe, it } from "node:test";
import { assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { Timestamp, collection, doc, serverTimestamp, setDoc, writeBatch } from "firebase/firestore";
import { getTestEnv, uid } from "./helpers.mjs";

let env;
before(async () => {
  env = await getTestEnv();
});
after(async () => {
  await env.cleanup();
});

const dbOf = (who) => env.authenticatedContext(who).firestore();

async function seedUsers(...uids) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    for (const u of uids) {
      await setDoc(doc(ctx.firestore(), "users", u), { displayName: u, identity: "test", isPrivate: false });
    }
  });
}

function postData(author) {
  return {
    authorId: author,
    authorName: author,
    authorIdentity: "test",
    text: "Hola",
    imageUrls: [],
    hashtags: [],
    mentionedUids: [],
    createdAt: serverTimestamp(),
    reactions: {},
    authorIsPrivate: false,
    authorIsWallPrivate: false,
  };
}

// Como Feed.jsx: el post junto con limits/{uid} (primer post: ventana nueva).
function publishPost(db, author, postId) {
  const batch = writeBatch(db);
  batch.set(doc(db, "posts", postId), postData(author));
  batch.set(
    doc(db, "limits", author),
    { lastPostAt: serverTimestamp(), postHourStart: serverTimestamp(), postHourCount: 1 },
    { merge: true }
  );
  return batch.commit();
}

describe("Lo que ya funcionaba sigue igual", () => {
  it("publicar en el Muro (con y sin limits)", async () => {
    const ana = uid("ana");
    await seedUsers(ana);
    const db = dbOf(ana);
    await assertSucceeds(publishPost(db, ana, doc(collection(db, "posts")).id));
    // La app vieja (sin limits) también, hasta el paso 3.
    const beto = uid("beto");
    await seedUsers(beto);
    await assertSucceeds(setDoc(doc(dbOf(beto), "posts", doc(collection(dbOf(beto), "posts")).id), postData(beto)));
  });

  it("el límite de 30 s entre posts sigue rechazando el segundo seguido", async () => {
    const ana = uid("ana");
    await seedUsers(ana);
    const db = dbOf(ana);
    await assertSucceeds(publishPost(db, ana, doc(collection(db, "posts")).id));
    const batch = writeBatch(db);
    batch.set(doc(db, "posts", doc(collection(db, "posts")).id), postData(ana));
    batch.set(doc(db, "limits", ana), { lastPostAt: serverTimestamp(), postHourCount: 2 }, { merge: true });
    await assertFails(batch.commit());
  });

  it("comentar un post (como PostComments en Feed.jsx)", async () => {
    const ana = uid("ana");
    const beto = uid("beto");
    await seedUsers(ana, beto);
    const postId = doc(collection(dbOf(ana), "posts")).id;
    await assertSucceeds(publishPost(dbOf(ana), ana, postId));
    const db = dbOf(beto);
    const batch = writeBatch(db);
    batch.set(doc(collection(db, "posts", postId, "comments")), {
      authorId: beto,
      authorName: beto,
      authorIdentity: "test",
      text: "¡Qué bien!",
      mentionedUids: [],
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, "limits", beto), { lastCommentAt: serverTimestamp() }, { merge: true });
    await assertSucceeds(batch.commit());
  });

  it("chatear (mensaje + resumen + limits, como sendChatMessage)", async () => {
    const ana = uid("ana");
    const beto = uid("beto");
    await seedUsers(ana, beto);
    const chatId = [ana, beto].sort().join("_");
    const db = dbOf(ana);
    const batch = writeBatch(db);
    batch.set(doc(collection(db, "chats", chatId, "messages")), {
      text: "Hola",
      senderId: ana,
      createdAt: serverTimestamp(),
    });
    batch.set(
      doc(db, "chats", chatId),
      {
        participants: [ana, beto],
        lastMessageAt: serverTimestamp(),
        lastSenderId: ana,
        lastType: "text",
        lastText: "Hola",
        writers: { [ana]: true },
      },
      { merge: true }
    );
    batch.set(doc(db, "limits", ana), { lastMessageAt: serverTimestamp() }, { merge: true });
    await assertSucceeds(batch.commit());
  });

  it("publicar un Momento con foto (momento + índice + limits, como publishMoment)", async () => {
    const ana = uid("ana");
    await seedUsers(ana);
    const db = dbOf(ana);
    const momentId = doc(collection(db, "moments")).id;
    const now = Date.now();
    const expireAt = now + 24 * 60 * 60 * 1000;
    const batch = writeBatch(db);
    batch.set(doc(db, "moments", momentId), {
      authorId: ana,
      imageURL: "https://example.com/m.jpg",
      storagePath: `momentImages/${ana}/${momentId}.jpg`,
      caption: "",
      createdAt: serverTimestamp(),
      expireAt: Timestamp.fromMillis(expireAt),
    });
    batch.set(doc(db, "momentIndex", ana), {
      ids: [momentId],
      times: { [momentId]: { createdAt: now, expireAt } },
      expireAt: Timestamp.fromMillis(expireAt),
    });
    batch.set(
      doc(db, "limits", ana),
      { lastMomentAt: serverTimestamp(), momentHourStart: serverTimestamp(), momentHourCount: 1 },
      { merge: true }
    );
    await assertSucceeds(batch.commit());
  });
});
