import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInAnonymously,
  signInWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  getFirestore,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyCs3zkZTbX0qaAYjgIJAaQz3hXa1ANh_HQ",
  authDomain: "atelier-gourmand-4f689.firebaseapp.com",
  projectId: "atelier-gourmand-4f689",
  messagingSenderId: "891024504391",
  appId: "1:891024504391:web:0d467c808f42ecf42fa362"
};
const OWNER_EMAIL = "ben97442@gmail.com";
const firebaseApp = initializeApp(firebaseConfig);
const auth = getAuth(firebaseApp);
const db = getFirestore(firebaseApp);

const STORAGE_KEY = "le-carnet-recettes-v1";
const SHOPPING_KEY = "le-carnet-courses-v1";
const WEEKLY_PLAN_KEY = "le-carnet-planning-v1";
const HTML5_QR_CODE_URL = "https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js";
const WEEK_DAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const MEALS = [{ id: "midi", label: "Midi" }, { id: "soir", label: "Soir" }];
const SHOPPING_AISLES = ["Fruits & légumes", "Boucherie & poissonnerie", "Produits frais", "Boulangerie", "Surgelés", "Boissons", "Épicerie", "Autres"];
const INGREDIENT_QUANTITY_PATTERN = /^(\s*)(\d+\s+(?:\d+\/\d+|[¼½¾⅓⅔⅛⅜⅝⅞])|\d+[¼½¾⅓⅔⅛⅜⅝⅞]|\d+\/\d+|\d+(?:[.,]\d+)?|[¼½¾⅛⅜⅝⅞⅓⅔])(?=\s|[a-zA-ZÀ-ÿµμ%°]|$)/u;

const starterRecipes = [
  {
    id: "starter-pasta",
    title: "Pâtes crémeuses au citron",
    category: "Plats",
    servings: 2,
    prepTime: 10,
    cookTime: 15,
    description: "Fraîches, simples et prêtes en un rien de temps.",
    ingredients: ["200 g de pâtes", "1 citron non traité", "15 cl de crème", "40 g de parmesan", "Quelques feuilles de basilic"],
    instructions: ["Faites cuire les pâtes dans une grande casserole d’eau salée.", "Prélevez le zeste du citron et pressez son jus.", "Faites chauffer la crème avec le zeste et le jus, puis ajoutez le parmesan.", "Mélangez avec les pâtes égouttées et servez avec le basilic."],
    emoji: "🍋"
  },
  {
    id: "starter-cake",
    title: "Gâteau moelleux aux pommes",
    category: "Desserts",
    servings: 6,
    prepTime: 15,
    cookTime: 35,
    description: "Le gâteau tout doux des goûters d’automne.",
    ingredients: ["3 pommes", "180 g de farine", "100 g de sucre", "2 œufs", "80 g de beurre fondu", "1 sachet de levure"],
    instructions: ["Préchauffez le four à 180 °C.", "Mélangez les œufs et le sucre, puis incorporez la farine et la levure.", "Ajoutez le beurre fondu et les pommes coupées en dés.", "Versez dans un moule et enfournez 35 minutes."],
    emoji: "🍎"
  },
  {
    id: "starter-salad",
    title: "Salade croquante de saison",
    category: "Entrées",
    servings: 2,
    prepTime: 15,
    cookTime: 0,
    description: "Quelques bons produits, une vinaigrette maison et c’est prêt.",
    ingredients: ["1 cœur de laitue", "1 pomme", "50 g de noix", "80 g de fromage de chèvre", "1 c. à soupe de miel"],
    instructions: ["Lavez et essorez la salade.", "Coupez la pomme en fines lamelles et émiettez le fromage.", "Préparez une vinaigrette avec le miel, du vinaigre et de l’huile.", "Assemblez avec les noix et servez aussitôt."],
    emoji: "🥗"
  }
];

let recipes = loadJson(STORAGE_KEY, null);
let shoppingItems = loadJson(SHOPPING_KEY, []);
let weeklyPlan = loadJson(WEEKLY_PLAN_KEY, {});
let selectedCategory = "Toutes";
let selectedPhoto = "";
let selectedImportPhoto = "";
let editingRecipeId = null;
let toastTimer;
let isOwner = false;
let cloudHasRecipes = false;
let cloudRecipeSnapshotReceived = false;
let localImportPending = false;
let activeRecipeId = null;
let stopReviewsListener = null;
let html5QrCode = null;
let html5QrCodeLoadPromise = null;
let isProductScannerRunning = false;
let productLookupPending = false;

if (!Array.isArray(recipes)) {
  recipes = starterRecipes;
  saveRecipes();
}
if (!Array.isArray(shoppingItems)) shoppingItems = [];
if (!weeklyPlan || typeof weeklyPlan !== "object" || Array.isArray(weeklyPlan)) weeklyPlan = {};
let localRecipesForInitialSync = JSON.parse(JSON.stringify(recipes));

const views = ["recipes", "add", "import", "shopping"];
const viewLabels = { recipes: "MES RECETTES", add: "AJOUTER UNE RECETTE", import: "IMPORTER UNE RECETTE", shopping: "PLANNING & COURSES" };

function loadJson(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch (error) {
    console.error(`Impossible de lire ${key} depuis le stockage local.`, error);
    return fallback;
  }
}

function saveRecipes() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(recipes));
  } catch (error) {
    console.error("Impossible d’enregistrer les recettes.", error);
    showToast("Enregistrement impossible : l’espace de stockage est peut-être plein.");
    throw error;
  }
}

function saveShopping() {
  try {
    localStorage.setItem(SHOPPING_KEY, JSON.stringify(shoppingItems));
  } catch (error) {
    console.error("Impossible d’enregistrer la liste de courses.", error);
    showToast("Impossible d’enregistrer la liste de courses.");
    throw error;
  }
}

function cloneRecipes(value) {
  return JSON.parse(JSON.stringify(value));
}

function setSyncStatus(message, isError = false) {
  const status = document.getElementById("sync-status");
  status.textContent = message;
  status.classList.toggle("sync-error", isError);
}

function setAdminPanelOpen(open) {
  const panel = document.getElementById("owner-auth-panel");
  const toggle = document.getElementById("admin-toggle");
  panel.classList.toggle("hidden", !open);
  toggle.setAttribute("aria-expanded", String(open));
}

function updateOwnerControls() {
  document.querySelectorAll('[data-view="add"], [data-view="import"], [data-go="add"]').forEach((button) => {
    button.classList.toggle("hidden", !isOwner);
  });
  document.getElementById("owner-logout-button").classList.toggle("hidden", !isOwner);
  document.getElementById("owner-login-form").classList.toggle("hidden", isOwner);
  document.querySelector(".owner-auth-note").textContent = isOwner
    ? "Connecté au carnet partagé."
    : "Connectez-vous pour gérer les recettes partagées.";
  document.getElementById("sync-local-button").classList.toggle(
    "hidden",
    !isOwner || !localImportPending || localRecipesForInitialSync.length === 0
  );
  if (!isOwner && ["add", "import"].includes(document.querySelector(".view.active")?.id.replace("view-", ""))) {
    goTo("recipes");
  }
}

function isOwnerEmail(email) {
  return String(email || "").toLocaleLowerCase("en-US") === OWNER_EMAIL.toLocaleLowerCase("en-US");
}

function toIsoDate(value) {
  if (value && typeof value.toDate === "function") return value.toDate().toISOString();
  if (typeof value === "string" && !Number.isNaN(Date.parse(value))) return new Date(value).toISOString();
  return "";
}

function reviewStatsFromList(reviews = []) {
  const valid = reviews.filter((review) => review && Number.isInteger(Number(review.rating))
    && Number(review.rating) >= 1 && Number(review.rating) <= 5);
  return {
    ratingCount: valid.length,
    ratingTotal: valid.reduce((sum, review) => sum + Number(review.rating), 0)
  };
}

function cloudRecipeData(recipe) {
  const aggregate = reviewStatsFromList(recipe.reviews || []);
  return {
    title: recipe.title || "",
    category: recipe.category || "Plats",
    servings: Number(recipe.servings) || 4,
    prepTime: Number(recipe.prepTime) || 0,
    cookTime: Number(recipe.cookTime) || 0,
    description: recipe.description || "",
    ingredients: Array.isArray(recipe.ingredients) ? recipe.ingredients : [],
    instructions: Array.isArray(recipe.instructions) ? recipe.instructions : [],
    variants: recipe.variants || "",
    videoUrl: recipe.videoUrl || "",
    videoUrlDisabled: Boolean(recipe.videoUrlDisabled),
    sourceUrl: recipe.sourceUrl || "",
    photo: recipe.photo || "",
    emoji: recipe.emoji || "🍽️",
    createdAt: recipe.createdAt || new Date().toISOString(),
    ratingCount: Number.isFinite(Number(recipe.ratingCount)) ? Number(recipe.ratingCount) : aggregate.ratingCount,
    ratingTotal: Number.isFinite(Number(recipe.ratingTotal)) ? Number(recipe.ratingTotal) : aggregate.ratingTotal
  };
}

function firestoreDocumentSize(data) {
  return new TextEncoder().encode(JSON.stringify(data)).length;
}

function publicationErrorMessage(error) {
  const message = String(error?.message || "");
  const code = String(error?.code || "");
  if (/firestore-document-too-large/i.test(message)) {
    return "Publication impossible : la photo ou la recette dépasse la taille maximale Firestore. Choisissez une photo plus légère.";
  }
  if (code === "permission-denied") {
    return "Publication refusée par Firebase. Vérifiez votre connexion propriétaire et les règles Firestore.";
  }
  if (code === "unavailable" || code === "network-request-failed") {
    return "Publication impossible : connexion à Firebase indisponible. Réessayez lorsque le réseau sera rétabli.";
  }
  if (code === "resource-exhausted" || /maximum.*size|too large/i.test(message)) {
    return "Publication impossible : le document Firestore est trop volumineux. Réduisez la taille de la photo.";
  }
  return "Publication Firestore échouée. Vérifiez votre connexion et les règles d’accès, puis réessayez.";
}

async function syncCloudRecipe(recipe) {
  if (!isOwner) throw new Error("Connectez-vous avec le compte propriétaire pour publier les recettes.");
  setSyncStatus("Synchronisation en cours…");
  recipe.createdAt = recipe.createdAt || new Date().toISOString();
  try {
    if (typeof recipe.photo === "string" && recipe.photo.startsWith("data:image/")) {
      recipe.photo = await resizePhotoDataUrl(recipe.photo, true);
    }
    const data = cloudRecipeData(recipe);
    if (firestoreDocumentSize(data) > 900 * 1024) throw new Error("firestore-document-too-large");
    await setDoc(doc(db, "recipes", recipe.id), data, { merge: true });
    setSyncStatus("Synchronisé en direct");
  } catch (error) {
    setSyncStatus(/firestore-document-too-large/i.test(String(error.message))
      ? "Échec de publication : recette trop volumineuse"
      : "Échec de publication", true);
    throw error;
  }
}

async function persistNewRecipe(recipe) {
  let cloudSyncFailed = false;
  let localCacheFailed = false;
  let cloudSyncError = null;
  try {
    await syncCloudRecipe(recipe);
  } catch (error) {
    cloudSyncFailed = true;
    cloudSyncError = error;
    console.error("La recette n’a pas pu être publiée dans Firestore.", error);
  }
  try {
    saveRecipes();
  } catch (error) {
    localCacheFailed = true;
    console.error("La recette n’a pas pu être mise en cache sur cet appareil.", error);
  }
  return { cloudSyncFailed, localCacheFailed, cloudSyncError };
}

async function publishLocalRecipes() {
  if (!isOwner || !localImportPending) return;
  const button = document.getElementById("sync-local-button");
  if (!window.confirm(`Publier ${localRecipesForInitialSync.length} recette(s) de cet appareil dans le carnet partagé ?`)) return;
  button.disabled = true;
  try {
    for (const recipe of localRecipesForInitialSync) {
      recipe.createdAt = recipe.createdAt || new Date().toISOString();
      Object.assign(recipe, reviewStatsFromList(recipe.reviews || []));
      await syncCloudRecipe(recipe);
      for (const review of recipe.reviews || []) {
        if (!Number.isInteger(Number(review.rating)) || Number(review.rating) < 1 || Number(review.rating) > 5) continue;
        const sourceId = String(review.id || "");
        const reviewId = `legacy-${/^[A-Za-z0-9_-]+$/.test(sourceId) ? sourceId : crypto.randomUUID()}`;
        await setDoc(doc(db, "recipes", recipe.id, "reviews", reviewId), {
          uid: "legacy",
          name: String(review.name || "Visiteur").slice(0, 50),
          comment: String(review.comment || "").slice(0, 500),
          rating: Number(review.rating),
          createdAt: toIsoDate(review.createdAt) || new Date().toISOString()
        });
      }
    }
    localImportPending = false;
    updateOwnerControls();
    showToast("Les recettes de cet appareil sont publiées dans le carnet partagé.");
  } catch (error) {
    console.error("Impossible de publier les recettes locales dans Firestore.", error);
    showToast(publicationErrorMessage(error));
  } finally {
    button.disabled = false;
  }
}

function startRecipeSync() {
  onSnapshot(collection(db, "recipes"), (snapshot) => {
    const isFirstSnapshot = !cloudRecipeSnapshotReceived;
    cloudHasRecipes = !snapshot.empty;
    if (isFirstSnapshot) localImportPending = !cloudHasRecipes;
    if (cloudHasRecipes || cloudRecipeSnapshotReceived) {
      const oldRecipes = recipes;
      recipes = snapshot.docs.map((recipeDoc) => {
        const data = recipeDoc.data();
        const previous = oldRecipes.find((item) => item.id === recipeDoc.id);
        return {
          ...data,
          id: recipeDoc.id,
          createdAt: toIsoDate(data.createdAt),
          reviews: [],
          cloudReviews: true,
          adjustedServings: previous?.adjustedServings
        };
      }).sort((a, b) => Date.parse(b.createdAt || "") - Date.parse(a.createdAt || ""));
      if (!localImportPending) localRecipesForInitialSync = cloneRecipes(recipes);
      try {
        saveRecipes();
      } catch (error) {
        console.error("Les recettes Firestore sont à jour, mais le cache local n’a pas pu être actualisé.", error);
      }
    }
    cloudRecipeSnapshotReceived = true;
    setSyncStatus(cloudHasRecipes ? "Synchronisé en direct" : "Carnet partagé prêt");
    updateOwnerControls();
    renderRecipes();
    renderPlanning();
    try {
      rebuildPlanningShopping();
    } catch (error) {
      console.error("Impossible de recalculer la liste à partir du planning synchronisé.", error);
    }
    if (activeRecipeId && document.getElementById("recipe-dialog").open) {
      const activeRecipe = recipes.find((item) => item.id === activeRecipeId);
      if (activeRecipe) refreshActiveRecipe(activeRecipe);
      else {
        document.getElementById("recipe-dialog").close();
        activeRecipeId = null;
      }
    }
  }, (error) => {
    console.error("Impossible de synchroniser les recettes Firestore.", error);
    setSyncStatus("Synchronisation indisponible", true);
    showToast("Connexion au carnet partagé impossible. Les données locales restent disponibles.");
  });
}

async function exportNotebook() {
  let exportedRecipes;
  let cloudReviewsIncluded = true;
  try {
    exportedRecipes = await Promise.all(recipes.map(async (recipe) => {
      const snapshot = await getDocs(collection(db, "recipes", recipe.id, "reviews"));
      return {
        ...recipe,
        reviews: snapshot.docs.map((reviewDoc) => ({
          id: reviewDoc.id,
          ...reviewDoc.data(),
          createdAt: toIsoDate(reviewDoc.data().createdAt)
        }))
      };
    }));
  } catch (error) {
    console.error("Impossible de récupérer tous les avis pour la sauvegarde.", error);
    cloudReviewsIncluded = false;
    exportedRecipes = cloneRecipes(recipes);
  }
  const backup = {
    format: "le-carnet-backup",
    version: 1,
    exportedAt: new Date().toISOString(),
    recipes: exportedRecipes,
    shoppingItems
  };
  const date = new Date().toISOString().slice(0, 10);
  let downloadUrl = "";
  let link;
  try {
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json;charset=utf-8" });
    downloadUrl = URL.createObjectURL(blob);
    link = document.createElement("a");
    link.href = downloadUrl;
    link.download = `atelier-gourmand-carnet-${date}.json`;
    link.hidden = true;
    document.body.appendChild(link);
    link.click();
    showToast(cloudReviewsIncluded
      ? `Sauvegarde JSON téléchargée (${recipes.length} recettes).`
      : "Sauvegarde locale téléchargée; les avis partagés n’ont pas pu être récupérés.");
  } catch (error) {
    console.error("Impossible de créer la sauvegarde JSON.", error);
    showToast("L’export a échoué. Vérifiez l’espace disponible sur votre appareil.");
  } finally {
    if (link) link.remove();
    if (downloadUrl) window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
  }
}

function getPhotoSource(photo) {
  if (typeof photo !== "string") return "";
  if (/^data:image\/(?:jpeg|png|webp);base64,/i.test(photo)) return photo;
  return safeUrl(photo);
}

function resizePhotoFile(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error("Le fichier sélectionné n’est pas une image."));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Cette photo n’a pas pu être lue."));
    reader.onload = () => {
      resizePhotoDataUrl(String(reader.result), false).then(resolve, reject);
    };
    reader.readAsDataURL(file);
  });
}

function resizePhotoDataUrl(source, onlyIfOversized) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onerror = () => reject(new Error("Cette photo ne peut pas être affichée."));
    image.onload = () => {
      try {
        const maxSide = 800;
        const longestSide = Math.max(image.width, image.height);
        if (onlyIfOversized && longestSide <= maxSide) {
          resolve(source);
          return;
        }
        const scale = Math.min(1, maxSide / longestSide);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(image.width * scale);
        canvas.height = Math.round(image.height * scale);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Impossible de redimensionner cette photo.");
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.75));
      } catch (error) {
        reject(error);
      }
    };
    image.src = source;
  });
}

function resetPhotoPreview(preview) {
  const placeholders = {
    "photo-preview": "<span>📷</span><strong>Votre photo</strong><small>Une image rend la recette encore plus appétissante.</small>",
    "import-photo-preview": "<span>📷</span><strong>Photo de la recette</strong><small>Facultatif · URL ou fichier image</small>"
  };
  preview.dataset.previewSource = "";
  preview.innerHTML = placeholders[preview.id];
}

function setPhotoPreview(preview, source, onError) {
  preview.dataset.previewSource = source;
  preview.innerHTML = `<img src="${escapeHtml(source)}" alt="Aperçu de la photo choisie">`;
  preview.querySelector("img").addEventListener("error", () => {
    if (preview.dataset.previewSource !== source) return;
    resetPhotoPreview(preview);
    if (onError) onError();
    showToast("La photo n’a pas pu être chargée. Vérifiez le fichier ou l’URL.");
  }, { once: true });
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function safeUrl(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function getBaseServings(recipe) {
  return Number(recipe.servings) || 4;
}

function getSelectedServings(recipe) {
  return Number(recipe.adjustedServings) || getBaseServings(recipe);
}

function parseIngredientQuantity(value) {
  const fractions = { "¼": 0.25, "½": 0.5, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 0.125, "⅜": 0.375, "⅝": 0.625, "⅞": 0.875 };
  const mixed = value.match(/^(\d+)\s+(.+)$/);
  if (mixed) return Number(mixed[1]) + parseIngredientQuantity(mixed[2]);

  const unicodeMixed = value.match(/^(\d+)([¼½¾⅓⅔⅛⅜⅝⅞])$/);
  if (unicodeMixed) return Number(unicodeMixed[1]) + fractions[unicodeMixed[2]];
  if (Object.prototype.hasOwnProperty.call(fractions, value)) return fractions[value];

  const fraction = value.match(/^(\d+)\/(\d+)$/);
  if (fraction) return Number(fraction[2]) ? Number(fraction[1]) / Number(fraction[2]) : NaN;
  return Number(value.replace(",", "."));
}

function formatIngredientQuantity(value) {
  const rounded = Number(value.toFixed(4));
  return String(rounded).replace(".", ",");
}

function scaleIngredient(ingredient, baseServings, targetServings) {
  const match = String(ingredient).match(INGREDIENT_QUANTITY_PATTERN);
  if (!match || !baseServings || !targetServings) return ingredient;

  const quantity = parseIngredientQuantity(match[2]);
  if (!Number.isFinite(quantity)) return ingredient;
  const scaledQuantity = quantity * targetServings / baseServings;
  return `${match[1]}${formatIngredientQuantity(scaledQuantity)}${ingredient.slice(match[0].length)}`;
}

function getVideoEmbed(value) {
  if (!value) return null;

  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;

  const host = url.hostname.toLowerCase();
  const youtubeHosts = ["youtube.com", "www.youtube.com", "m.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"];
  let videoId = "";
  if (youtubeHosts.includes(host) || host === "youtu.be" || host === "www.youtu.be") {
    if (host === "youtu.be" || host === "www.youtu.be") {
      videoId = url.pathname.split("/").filter(Boolean)[0] || "";
    } else if (url.pathname === "/watch") {
      videoId = url.searchParams.get("v") || "";
    } else {
      videoId = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([^/]+)/)?.[1] || "";
    }
    if (!/^[\w-]{11}$/.test(videoId)) return null;
    return { platform: "youtube", src: `https://www.youtube-nocookie.com/embed/${videoId}` };
  }

  if (["tiktok.com", "www.tiktok.com", "m.tiktok.com"].includes(host)) {
    const match = url.pathname.match(/\/@[^/]+\/video\/(\d+)(?:\/|$)/)
      || url.pathname.match(/^\/(?:embed\/v2|player\/v1)\/(\d+)(?:\/|$)/);
    if (!match) return null;
    return { platform: "tiktok", src: `https://www.tiktok.com/player/v1/${match[1]}` };
  }

  return null;
}

function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
}

function goTo(view) {
  if (!views.includes(view)) return;
  if (view !== "shopping") {
    document.getElementById("product-scanner-panel").classList.add("hidden");
    if (isProductScannerRunning) stopProductScanner();
  }
  if (["add", "import"].includes(view) && !isOwner) {
    setAdminPanelOpen(true);
    document.getElementById("owner-auth-panel").scrollIntoView({ behavior: "smooth", block: "nearest" });
    document.querySelector("#owner-login-form [name='email']").focus();
    showToast("Connectez-vous comme propriétaire pour modifier le carnet.");
    return;
  }
  document.querySelectorAll(".view").forEach((section) => section.classList.toggle("active", section.id === `view-${view}`));
  document.querySelectorAll(".nav-link").forEach((button) => button.classList.toggle("active", button.dataset.view === view));
  document.getElementById("breadcrumb-current").textContent = viewLabels[view];
  if (view === "recipes") renderRecipes();
  if (view === "shopping") {
    renderPlanning();
    renderShopping();
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function recipeCover(recipe, large = false) {
  const photoSource = getPhotoSource(recipe.photo);
  if (photoSource) return `<img class="recipe-photo-image" src="${escapeHtml(photoSource)}" alt="${escapeHtml(recipe.title)}" loading="lazy">`;
  const emoji = recipe.emoji || "🍽️";
  return `<span class="cover-emoji${large ? " large" : ""}" aria-hidden="true">${escapeHtml(emoji)}</span>`;
}

function attachRecipePhotoFallback(image, recipe, notify = true) {
  image.addEventListener("error", () => {
    const fallback = document.createElement("span");
    fallback.className = "cover-emoji";
    fallback.textContent = recipe.emoji || "🍽️";
    fallback.setAttribute("aria-hidden", "true");
    image.replaceWith(fallback);
    if (notify) showToast("La photo de cette recette n’a pas pu être chargée.");
  }, { once: true });
}

function isNewRecipe(recipe) {
  const createdAt = Date.parse(toIsoDate(recipe.createdAt) || "");
  const age = Date.now() - createdAt;
  return Number.isFinite(createdAt) && age >= 0 && age <= 7 * 24 * 60 * 60 * 1000;
}

function renderRecipes() {
  const query = document.getElementById("recipe-search").value.trim().toLocaleLowerCase("fr");
  const visible = recipes.filter((recipe) => {
    const matchesCategory = selectedCategory === "Toutes" || recipe.category === selectedCategory;
    const matchesQuery = !query || [recipe.title, recipe.description, ...(recipe.ingredients || [])]
      .join(" ").toLocaleLowerCase("fr").includes(query);
    return matchesCategory && matchesQuery;
  });
  document.getElementById("recipe-count").textContent = recipes.length;
  const grid = document.getElementById("recipe-grid");
  grid.innerHTML = visible.map((recipe) => `
    <article class="recipe-card">
      <button class="card-open" data-recipe-id="${escapeHtml(recipe.id)}" aria-label="Ouvrir ${escapeHtml(recipe.title)}">
        <div class="recipe-cover ${getPhotoSource(recipe.photo) ? "" : `cover-${escapeHtml((recipe.category || "Plats").toLocaleLowerCase("fr"))}`}">
          ${recipeCover(recipe)}
          <span class="cover-tag">${escapeHtml(recipe.category || "Recette")}</span>
          ${isNewRecipe(recipe) ? '<span class="new-recipe-badge">Nouveau</span>' : ""}
        </div>
        <div class="recipe-card-body">
          <h3>${escapeHtml(recipe.title)}</h3>
          <p class="recipe-description">${escapeHtml(recipe.description || "Une recette à garder précieusement.")}</p>
          <div class="recipe-meta">
            <span>◷ ${Number(recipe.prepTime || 0) + Number(recipe.cookTime || 0)} min</span>
            <span>♧ ${escapeHtml(getSelectedServings(recipe))} portions</span>
            <span>☷ ${(recipe.ingredients || []).length} ingrédients</span>
            <span class="recipe-rating">${renderRatingInline(recipe)}</span>
          </div>
        </div>
      </button>
    </article>
  `).join("");
  grid.querySelectorAll("[data-recipe-id]").forEach((button) => button.addEventListener("click", () => openRecipe(button.dataset.recipeId)));
  grid.querySelectorAll(".recipe-photo-image").forEach((image) => {
    const recipeId = image.closest("[data-recipe-id]").dataset.recipeId;
    const recipe = recipes.find((item) => item.id === recipeId);
    if (recipe) attachRecipePhotoFallback(image, recipe, false);
  });
  document.getElementById("recipe-empty").classList.toggle("hidden", visible.length !== 0);
  grid.classList.toggle("hidden", visible.length === 0);
}

function getReviewStats(recipe) {
  if (recipe.cloudReviews && !recipe.reviewsLoaded) {
    const count = Number(recipe.ratingCount) || 0;
    const total = Number(recipe.ratingTotal) || 0;
    return { reviews: [], average: count ? total / count : 0, count };
  }
  const reviews = Array.isArray(recipe.reviews)
    ? recipe.reviews.filter((review) => review && Number.isInteger(Number(review.rating)) && Number(review.rating) >= 1 && Number(review.rating) <= 5)
    : [];
  const average = reviews.length
    ? reviews.reduce((sum, review) => sum + Number(review.rating), 0) / reviews.length
    : 0;
  return { reviews, average, count: reviews.length };
}

function renderStars(rating) {
  const roundedRating = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
  const label = `${Number(rating).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} sur 5`;
  return `<span class="display-stars" role="img" aria-label="${escapeHtml(label)}">${"★".repeat(roundedRating)}<span class="stars-empty">${"☆".repeat(5 - roundedRating)}</span></span>`;
}

function renderRatingInline(recipe) {
  const { count, average } = getReviewStats(recipe);
  return count
    ? `<span class="rating-value">★ ${average.toFixed(1).replace(".", ",")}</span> <span class="rating-count">(${count})</span>`
    : `<span class="rating-empty">☆ Pas encore notée</span>`;
}

function renderRecipeReviews(recipe) {
  const { reviews, average, count } = getReviewStats(recipe);
  const summary = document.getElementById("reviews-summary");
  const list = document.getElementById("reviews-list");
  if (!summary || !list) return;

  summary.innerHTML = count
    ? `<strong class="review-average">${average.toFixed(1).replace(".", ",")}<span> / 5</span></strong>${renderStars(average)}<span class="review-count">${count} avis</span>`
    : `<strong class="review-average">—<span> / 5</span></strong>${renderStars(0)}<span class="review-count">Aucun avis pour le moment</span>`;

  list.innerHTML = recipe.cloudReviews && !recipe.reviewsLoaded
    ? (recipe.reviewsLoadFailed
      ? `<p class="reviews-empty">Les avis sont temporairement indisponibles.</p>`
      : count
      ? `<p class="reviews-empty">Chargement des avis…</p>`
      : `<p class="reviews-empty">Soyez le premier à partager votre avis sur cette recette.</p>`)
    : count
    ? [...reviews].sort((a, b) => Date.parse(toIsoDate(b.createdAt) || "") - Date.parse(toIsoDate(a.createdAt) || "")).map((review) => {
      const date = review.createdAt ? new Date(toIsoDate(review.createdAt)) : null;
      const dateLabel = date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString("fr-FR") : "";
      return `<article class="review-item">
        <div class="review-item-head"><strong>${escapeHtml(review.name || "Visiteur")}</strong>${renderStars(Number(review.rating))}<time>${escapeHtml(dateLabel)}</time></div>
        <p>${escapeHtml(review.comment || "")}</p>
      </article>`;
    }).join("")
    : `<p class="reviews-empty">Soyez le premier à partager votre avis sur cette recette.</p>`;
}

function watchRecipeReviews(recipe) {
  if (stopReviewsListener) stopReviewsListener();
  recipe.reviewsLoaded = false;
  recipe.reviewsLoadFailed = false;
  stopReviewsListener = onSnapshot(collection(db, "recipes", recipe.id, "reviews"), (snapshot) => {
    if (activeRecipeId !== recipe.id) return;
    const currentRecipe = recipes.find((item) => item.id === recipe.id) || recipe;
    currentRecipe.reviews = snapshot.docs.map((reviewDoc) => ({ id: reviewDoc.id, ...reviewDoc.data() }));
    currentRecipe.reviewsLoaded = true;
    currentRecipe.reviewsLoadFailed = false;
    renderRecipeReviews(currentRecipe);
    renderRecipes();
  }, (error) => {
    console.error(`Impossible de charger les avis de « ${recipe.title} ».`, error);
    const currentRecipe = recipes.find((item) => item.id === recipe.id) || recipe;
    currentRecipe.reviewsLoadFailed = true;
    renderRecipeReviews(currentRecipe);
    showToast("Les avis ne peuvent pas être chargés pour le moment.");
  });
}

function refreshActiveRecipe(recipe) {
  const dialog = document.getElementById("recipe-dialog");
  if (!dialog.open || !recipe || !document.getElementById("recipe-edit-panel").classList.contains("hidden")) return;
  const form = document.getElementById("review-form");
  const draft = form ? {
    name: form.elements.namedItem("reviewName").value,
    comment: form.elements.namedItem("reviewComment").value,
    rating: form.querySelector("input[name='reviewRating']:checked")?.value || ""
  } : null;
  openRecipe(recipe.id);
  if (!draft) return;
  const updatedForm = document.getElementById("review-form");
  updatedForm.elements.namedItem("reviewName").value = draft.name;
  updatedForm.elements.namedItem("reviewComment").value = draft.comment;
  if (draft.rating) {
    const ratingInput = updatedForm.querySelector(`input[name='reviewRating'][value="${draft.rating}"]`);
    ratingInput.checked = true;
    updatedForm.querySelectorAll(".star-picker label").forEach((label) => {
      label.classList.toggle("selected", Number(label.dataset.rating) <= Number(draft.rating));
    });
  }
}

async function submitReview(recipe, review) {
  let user = auth.currentUser;
  if (!user) {
    const credential = await signInAnonymously(auth);
    user = credential.user;
  }
  const recipeRef = doc(db, "recipes", recipe.id);
  const reviewRef = doc(db, "recipes", recipe.id, "reviews", user.uid);
  await runTransaction(db, async (transaction) => {
    const recipeSnapshot = await transaction.get(recipeRef);
    const reviewSnapshot = await transaction.get(reviewRef);
    if (!recipeSnapshot.exists()) throw new Error("Cette recette n’est pas encore publiée dans le carnet partagé.");
    if (reviewSnapshot.exists()) throw new Error("Un avis a déjà été publié avec ce compte pour cette recette.");
    const data = recipeSnapshot.data();
    const ratingCount = Number(data.ratingCount) || 0;
    const ratingTotal = Number(data.ratingTotal) || 0;
    transaction.set(reviewRef, {
      uid: user.uid,
      name: review.name,
      comment: review.comment,
      rating: review.rating,
      createdAt: serverTimestamp()
    });
    transaction.update(recipeRef, {
      ratingCount: ratingCount + 1,
      ratingTotal: ratingTotal + review.rating
    });
  });
}

async function deleteCloudRecipe(recipe) {
  if (!isOwner) throw new Error("Seul le propriétaire peut supprimer une recette.");
  const reviewSnapshot = await getDocs(collection(db, "recipes", recipe.id, "reviews"));
  for (const reviewDoc of reviewSnapshot.docs) await deleteDoc(reviewDoc.ref);
  await deleteDoc(doc(db, "recipes", recipe.id));
}

function openRecipe(id) {
  const recipe = recipes.find((item) => item.id === id);
  if (!recipe) return;
  activeRecipeId = id;
  document.getElementById("recipe-detail").classList.remove("hidden");
  document.getElementById("recipe-edit-panel").classList.add("hidden");
  document.getElementById("recipe-dialog").setAttribute("aria-labelledby", "dialog-title");
  editingRecipeId = null;
  const sourceUrl = safeUrl(recipe.sourceUrl);
  const video = getVideoEmbed(recipe.videoUrl || (!recipe.videoUrlDisabled ? recipe.sourceUrl : ""));
  const instructions = stepsFrom((recipe.instructions || []).join("\n"));
  const baseServings = getBaseServings(recipe);
  const selectedServings = getSelectedServings(recipe);
  document.getElementById("recipe-detail").innerHTML = `
    <div class="detail-cover ${getPhotoSource(recipe.photo) ? "" : `cover-${escapeHtml((recipe.category || "Plats").toLocaleLowerCase("fr"))}`}">${recipeCover(recipe, true)}</div>
    ${isOwner ? `<div class="detail-photo-actions">
      <button class="button button-outline" id="change-recipe-photo" type="button">Ajouter ou changer la photo</button>
      <input id="existing-recipe-photo-file" type="file" accept="image/*" hidden>
      <div class="detail-photo-url">
        <input id="existing-recipe-photo-url" type="url" value="${escapeHtml(getPhotoSource(recipe.photo).startsWith("data:image/") ? "" : getPhotoSource(recipe.photo))}" placeholder="https://exemple.fr/ma-photo.jpg" aria-label="URL de la photo">
        <button class="button button-outline" id="save-recipe-photo-url" type="button">Utiliser l’URL</button>
      </div>
    </div>` : ""}
    <div class="detail-content">
      <p class="eyebrow"><span class="eyebrow-line"></span> ${escapeHtml(recipe.category || "RECETTE").toLocaleUpperCase("fr")}</p>
      <h2 id="dialog-title">${escapeHtml(recipe.title)}</h2>
      <p>${escapeHtml(recipe.description || "")}</p>
      <div class="detail-meta">
        <span>◷ ${Number(recipe.prepTime || 0)} min de préparation</span>
        <span>♨ ${Number(recipe.cookTime || 0)} min de cuisson</span>
        <div class="servings-control"><span>♧ Portions</span><button type="button" data-servings-step="-1" aria-label="Retirer une portion">−</button><input id="recipe-servings" type="number" min="1" max="100" step="1" value="${escapeHtml(selectedServings)}" aria-label="Nombre de portions"><button type="button" data-servings-step="1" aria-label="Ajouter une portion">+</button></div>
      </div>
      ${video ? `<section class="recipe-video-section"><h3>Vidéo de la recette</h3><div class="video-player video-player-${video.platform}"><iframe src="${escapeHtml(video.src)}" title="Vidéo de ${escapeHtml(recipe.title)}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div></section>` : ""}
      <h3>Ingrédients</h3><ul id="recipe-ingredient-list">${(recipe.ingredients || []).map((item) => `<li>${escapeHtml(scaleIngredient(item, baseServings, selectedServings))}</li>`).join("")}</ul>
      ${instructions.length ? `<h3>Préparation</h3><ol>${instructions.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ol>` : ""}
      <section class="recipe-variants-section">
        <h3>Variantes, astuces et explications d’épices</h3>
        ${isOwner ? `<form id="variants-form">
          <label class="sr-only" for="recipe-variants">Variantes, astuces et explications d’épices</label>
          <textarea id="recipe-variants" name="variants" rows="4" maxlength="1500" placeholder="Ajoutez ici vos variantes, astuces de préparation ou explications sur les épices…">${escapeHtml(recipe.variants || "")}</textarea>
          <button class="button button-outline" type="submit">Enregistrer ces notes</button>
        </form>` : `<p>${escapeHtml(recipe.variants || "Aucune variante ou astuce publiée pour le moment.")}</p>`}
      </section>
      ${sourceUrl ? `<p><a class="source-link" href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer">Voir la publication d’origine ↗</a></p>` : ""}
      <div class="detail-actions">${isOwner ? `<button class="button button-outline" id="edit-recipe" type="button">Modifier la recette</button>` : ""}<button class="button button-primary" id="add-recipe-to-list">＋ Ajouter les ingrédients aux courses</button>${isOwner ? `<button class="button button-outline" id="delete-recipe">Supprimer la recette</button>` : ""}</div>
      <section class="reviews-section">
        <h3>Avis et notes</h3>
        <div class="reviews-summary" id="reviews-summary"></div>
        <p class="review-storage-note">Les avis sont partagés en direct avec les visiteurs. Un avis par compte et par recette.</p>
        <form class="review-form" id="review-form">
          <fieldset class="rating-fieldset">
            <legend>Votre note <span aria-hidden="true">*</span></legend>
            <div class="star-picker">
              ${[1, 2, 3, 4, 5].map((rating) => `<label data-rating="${rating}"><input type="radio" name="reviewRating" value="${rating}" required><span aria-hidden="true">★</span><span class="sr-only">${rating} étoile${rating > 1 ? "s" : ""}</span></label>`).join("")}
            </div>
          </fieldset>
          <label class="field-label">Votre prénom<input name="reviewName" required maxlength="50" placeholder="Ex. Camille"></label>
          <label class="field-label">Votre commentaire<textarea name="reviewComment" rows="3" required maxlength="500" placeholder="Qu’avez-vous pensé de cette recette ?"></textarea></label>
          <button class="button button-primary" type="submit">Publier mon avis</button>
        </form>
        <div class="reviews-list" id="reviews-list"></div>
      </section>
    </div>`;
  renderRecipeReviews(recipe);
  const detailPhoto = document.querySelector("#recipe-detail .recipe-photo-image");
  if (detailPhoto) attachRecipePhotoFallback(detailPhoto, recipe);
  if (isOwner) {
    document.getElementById("change-recipe-photo").addEventListener("click", () => document.getElementById("existing-recipe-photo-file").click());
    document.getElementById("existing-recipe-photo-file").addEventListener("change", async (event) => {
      const file = event.target.files[0];
      if (!file) return;
      try {
        await updateRecipePhoto(recipe, await resizePhotoFile(file));
      } catch (error) {
        showToast(error.message || "Cette photo n’a pas pu être traitée.");
      } finally {
        event.target.value = "";
      }
    });
    document.getElementById("save-recipe-photo-url").addEventListener("click", () => {
      const photoUrl = document.getElementById("existing-recipe-photo-url").value.trim();
      const source = safeUrl(photoUrl);
      if (!source) {
        showToast("Collez une URL d’image valide en http ou https.");
        return;
      }
      updateRecipePhoto(recipe, source);
    });
    document.getElementById("variants-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      recipe.variants = document.getElementById("recipe-variants").value.trim();
      try {
        saveRecipes();
      } catch {
        return;
      }
      try {
        await syncCloudRecipe(recipe);
      } catch (error) {
        console.error("Impossible de synchroniser les variantes.", error);
        showToast(`Variantes non partagées. ${publicationErrorMessage(error)}`);
        return;
      }
      showToast("Variantes et astuces partagées.");
    });
  }
  document.querySelectorAll(".star-picker input[name='reviewRating']").forEach((input) => input.addEventListener("change", () => {
    document.querySelectorAll(".star-picker label").forEach((label) => {
      label.classList.toggle("selected", Number(label.dataset.rating) <= Number(input.value));
    });
  }));
  document.getElementById("review-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const name = String(formData.get("reviewName") || "").trim();
    const comment = String(formData.get("reviewComment") || "").trim();
    const rating = Number(formData.get("reviewRating"));
    if (!name || !comment || !Number.isInteger(rating) || rating < 1 || rating > 5) {
      showToast("Indiquez votre prénom, une note de 1 à 5 et un commentaire.");
      return;
    }

    try {
      await submitReview(recipe, { name, comment, rating });
    } catch (error) {
      console.error("Impossible de publier cet avis dans Firestore.", error);
      showToast(error.message || "L’avis n’a pas pu être publié. Réessayez plus tard.");
      return;
    }
    event.currentTarget.reset();
    document.querySelectorAll(".star-picker label").forEach((label) => label.classList.remove("selected"));
    showToast("Merci pour votre avis, il est maintenant partagé.");
  });
  const servingsInput = document.getElementById("recipe-servings");
  servingsInput.addEventListener("input", () => {
    const servings = Number(servingsInput.value);
    if (Number.isInteger(servings) && servings >= 1 && servings <= 100) {
      updateRecipePortions(recipe, servings);
    }
  });
  servingsInput.addEventListener("change", () => {
    const servings = Number(servingsInput.value);
    if (!Number.isInteger(servings) || servings < 1 || servings > 100) {
      servingsInput.value = getSelectedServings(recipe);
    }
  });
  document.querySelectorAll("[data-servings-step]").forEach((button) => button.addEventListener("click", () => {
    const nextServings = Math.max(1, Math.min(100, Number(servingsInput.value || selectedServings) + Number(button.dataset.servingsStep)));
    servingsInput.value = nextServings;
    updateRecipePortions(recipe, nextServings);
  }));
  document.getElementById("add-recipe-to-list").addEventListener("click", () => addRecipeIngredients(recipe));
  if (isOwner) {
    document.getElementById("edit-recipe").addEventListener("click", () => openRecipeEditor(recipe));
  }
  document.getElementById("delete-recipe")?.addEventListener("click", async () => {
    if (!window.confirm(`Supprimer « ${recipe.title} » de votre carnet ?`)) return;
    try {
      await deleteCloudRecipe(recipe);
      recipes = recipes.filter((item) => item.id !== recipe.id);
      try {
        saveRecipes();
      } catch (error) {
        console.error("La recette est supprimée du carnet partagé, mais le cache local n’a pas été actualisé.", error);
      }
      document.getElementById("recipe-dialog").close();
      activeRecipeId = null;
      renderRecipes();
      showToast("Recette supprimée du carnet partagé.");
    } catch (error) {
      console.error("Impossible de supprimer la recette dans Firestore.", error);
      showToast("La recette n’a pas pu être supprimée. Vérifiez la connexion.");
    }
  });
  watchRecipeReviews(recipe);
  const dialog = document.getElementById("recipe-dialog");
  if (!dialog.open) dialog.showModal();
}

function openRecipeEditor(recipe) {
  const form = document.getElementById("edit-recipe-form");
  const servings = getSelectedServings(recipe);
  form.elements.namedItem("title").value = recipe.title || "";
  form.elements.namedItem("servings").value = servings;
  form.elements.namedItem("prepTime").value = Number(recipe.prepTime) || 0;
  form.elements.namedItem("cookTime").value = Number(recipe.cookTime) || 0;
  form.elements.namedItem("ingredients").value = (recipe.ingredients || [])
    .map((ingredient) => scaleIngredient(ingredient, getBaseServings(recipe), servings)).join("\n");
  form.elements.namedItem("instructions").value = stepsFrom((recipe.instructions || []).join("\n")).join("\n");
  form.elements.namedItem("videoUrl").value = recipe.videoUrl || (!recipe.videoUrlDisabled && getVideoEmbed(recipe.sourceUrl) ? recipe.sourceUrl : "");
  editingRecipeId = recipe.id;
  document.getElementById("recipe-detail").classList.add("hidden");
  document.getElementById("recipe-edit-panel").classList.remove("hidden");
  document.getElementById("recipe-dialog").setAttribute("aria-labelledby", "edit-recipe-heading");
}

function updateShoppingForEditedRecipe(recipe, previousIngredients, nextIngredients, servings) {
  const usedIndexes = new Set();
  let changed = false;
  const updatedItems = [];

  shoppingItems.forEach((item) => {
    let ingredientIndex = item.recipeId === recipe.id ? Number(item.ingredientIndex) : -1;
    if (ingredientIndex < 0 && !item.recipeId) {
      ingredientIndex = previousIngredients.findIndex((ingredient, index) =>
        !usedIndexes.has(index)
        && item.text.trim().toLocaleLowerCase("fr") === ingredient.trim().toLocaleLowerCase("fr"));
    }

    if (ingredientIndex < 0) {
      updatedItems.push(item);
      return;
    }

    usedIndexes.add(ingredientIndex);
    const ingredient = nextIngredients[ingredientIndex];
    if (!ingredient) {
      changed = true;
      return;
    }

    const text = scaleIngredient(ingredient, servings, servings);
    const updatedItem = {
      ...item,
      text,
      checked: item.text === text ? item.checked : false,
      recipeId: recipe.id,
      ingredientIndex
    };
    if (JSON.stringify(updatedItem) !== JSON.stringify(item)) changed = true;
    updatedItems.push(updatedItem);
  });

  return { items: changed ? updatedItems : shoppingItems, changed };
}

async function saveEditedRecipe(event) {
  event.preventDefault();
  const recipe = recipes.find((item) => item.id === editingRecipeId);
  if (!recipe) {
    showToast("Cette recette n’existe plus.");
    return;
  }

  const formData = Object.fromEntries(new FormData(event.currentTarget).entries());
  const title = formData.title.trim();
  const servings = Number(formData.servings);
  const prepTime = Number(formData.prepTime);
  const cookTime = Number(formData.cookTime);
  const ingredients = linesFrom(formData.ingredients || "");
  const instructions = stepsFrom(formData.instructions || "");
  if (!title || !ingredients.length
    || !Number.isInteger(servings) || servings < 1 || servings > 100
    || !Number.isInteger(prepTime) || prepTime < 0 || prepTime > 1440
    || !Number.isInteger(cookTime) || cookTime < 0 || cookTime > 1440) {
    showToast("Vérifiez le titre, les portions, les temps et la liste d’ingrédients.");
    return;
  }
  if (!hasValidVideoUrl(formData)) return;

  const previousRecipe = {
    ...recipe,
    ingredients: [...(recipe.ingredients || [])],
    instructions: [...(recipe.instructions || [])]
  };
  const selectedServings = getSelectedServings(recipe);
  const previousIngredients = previousRecipe.ingredients
    .map((ingredient) => scaleIngredient(ingredient, getBaseServings(recipe), selectedServings));
  const previousShoppingItems = shoppingItems;
  const shoppingUpdate = updateShoppingForEditedRecipe(recipe, previousIngredients, ingredients, servings);

  recipe.title = title;
  recipe.servings = servings;
  recipe.adjustedServings = servings;
  recipe.prepTime = prepTime;
  recipe.cookTime = cookTime;
  recipe.ingredients = ingredients;
  recipe.instructions = instructions;
  recipe.videoUrl = formData.videoUrl.trim();
  recipe.videoUrlDisabled = !recipe.videoUrl;
  shoppingItems = shoppingUpdate.items;

  let recipeSaved = false;
  try {
    saveRecipes();
    recipeSaved = true;
    if (shoppingUpdate.changed) saveShopping();
  } catch {
    Object.assign(recipe, previousRecipe);
    shoppingItems = previousShoppingItems;
    if (recipeSaved) {
      try {
        saveRecipes();
      } catch (error) {
        console.error("Impossible de rétablir la recette après l’échec de la liste de courses.", error);
      }
    }
    return;
  }

  let cloudSyncError = null;
  try {
    await syncCloudRecipe(recipe);
  } catch (error) {
    cloudSyncError = error;
    console.error("La recette a été enregistrée localement, mais sa synchronisation a échoué.", error);
  }
  try {
    rebuildPlanningShopping();
  } catch (error) {
    console.error("Impossible de recalculer les courses après la modification de la recette.", error);
  }
  event.currentTarget.reset();
  document.getElementById("recipe-dialog").close();
  renderRecipes();
  renderPlanning();
  renderShopping();
  openRecipe(recipe.id);
  showToast(cloudSyncError
    ? `Modification enregistrée sur cet appareil, mais non partagée. ${publicationErrorMessage(cloudSyncError)}`
    : "La recette modifiée est maintenant partagée.");
}

async function updateRecipePhoto(recipe, photo) {
  const source = getPhotoSource(photo);
  if (!source) {
    showToast("Choisissez une image ou collez une URL valide en http ou https.");
    return false;
  }

  recipe.photo = source;

  renderRecipes();
  const detailCover = document.querySelector("#recipe-detail .detail-cover");
  if (detailCover) {
    detailCover.className = `detail-cover ${getPhotoSource(recipe.photo) ? "" : `cover-${escapeHtml((recipe.category || "Plats").toLocaleLowerCase("fr"))}`}`;
    detailCover.innerHTML = recipeCover(recipe, true);
    const image = detailCover.querySelector(".recipe-photo-image");
    if (image) attachRecipePhotoFallback(image, recipe);
  }
  const photoUrlInput = document.getElementById("existing-recipe-photo-url");
  if (photoUrlInput) photoUrlInput.value = source.startsWith("data:image/") ? "" : source;
  let cloudSyncError = null;
  try {
    await syncCloudRecipe(recipe);
  } catch (error) {
    cloudSyncError = error;
    console.error("Impossible de synchroniser la photo de la recette.", error);
  }
  try {
    saveRecipes();
  } catch (error) {
    console.error("Impossible d’enregistrer localement la photo de la recette.", error);
    showToast(cloudSyncError
      ? "La photo n’a pas pu être sauvegardée ni partagée."
      : "Photo partagée, mais impossible de la mettre en cache sur cet appareil.");
    return false;
  }
  showToast(cloudSyncError
    ? `Photo gardée sur cet appareil, mais non partagée. ${publicationErrorMessage(cloudSyncError)}`
    : "Photo partagée avec les visiteurs.");
  return true;
}

function updateRecipePortions(recipe, targetServings) {
  if (getSelectedServings(recipe) === targetServings) return;
  const previousServings = recipe.adjustedServings;
  recipe.adjustedServings = targetServings;
  try {
    saveRecipes();
  } catch {
    recipe.adjustedServings = previousServings;
    document.getElementById("recipe-servings").value = getSelectedServings(recipe);
    return;
  }

  const baseServings = getBaseServings(recipe);
  document.getElementById("recipe-ingredient-list").innerHTML = (recipe.ingredients || [])
    .map((item) => `<li>${escapeHtml(scaleIngredient(item, baseServings, targetServings))}</li>`).join("");

  const previousShoppingItems = shoppingItems;
  shoppingItems = shoppingItems.map((item) => {
    if (item.recipeId !== recipe.id) return item;
    const ingredient = recipe.ingredients[item.ingredientIndex];
    return ingredient ? { ...item, text: scaleIngredient(ingredient, baseServings, targetServings) } : item;
  });
  if (shoppingItems.some((item, index) => item !== previousShoppingItems[index])) {
    try {
      saveShopping();
      renderShopping();
    } catch {
      shoppingItems = previousShoppingItems;
    }
  }
  renderRecipes();
}

function addRecipeIngredients(recipe) {
  const baseServings = getBaseServings(recipe);
  const targetServings = getSelectedServings(recipe);
  const previousShoppingItems = shoppingItems;
  const updatedShoppingItems = shoppingItems.map((item) => ({ ...item }));
  const recipeItems = new Map(updatedShoppingItems
    .filter((item) => item.recipeId === recipe.id)
    .map((item) => [item.ingredientIndex, item]));
  const newItems = [];
  (recipe.ingredients || []).forEach((ingredient, ingredientIndex) => {
    const text = scaleIngredient(ingredient, baseServings, targetServings);
    let item = recipeItems.get(ingredientIndex);
    if (!item) {
      item = updatedShoppingItems.find((entry) => !entry.recipeId
        && entry.text.trim().toLocaleLowerCase("fr") === ingredient.trim().toLocaleLowerCase("fr"));
      if (item) {
        item.recipeId = recipe.id;
        item.ingredientIndex = ingredientIndex;
      }
    }
    if (item) {
      item.text = text;
    } else {
      newItems.push({ id: crypto.randomUUID(), text, checked: false, recipeId: recipe.id, ingredientIndex });
    }
  });
  shoppingItems = [...updatedShoppingItems, ...newItems];
  try {
    saveShopping();
  } catch {
    shoppingItems = previousShoppingItems;
    return;
  }
  renderShopping();
  showToast(newItems.length ? `${newItems.length} ingrédient${newItems.length > 1 ? "s ajoutés" : " ajouté"} à la liste.` : "Les quantités de cette recette ont été mises à jour.");
}

function normalizedIngredient(value) {
  return String(value).trim().toLocaleLowerCase("fr")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/œ/g, "oe")
    .replace(/[’']/g, " ").replace(/[.,;:]/g, " ").replace(/\s+/g, " ");
}

function shoppingAisle(value) {
  const text = normalizedIngredient(value);
  if (/\b(pommes?|citrons?|laitues?|salades?|basilics?|oignons?|ails?|tomates?|carottes?|courgettes?|poivrons?|legumes?|fruits?|champignons?|pomme de terre|avocats?|concombres?)\b/.test(text)) return "Fruits & légumes";
  if (/\b(poulets?|boeufs?|porcs?|viandes?|poissons?|saumons?|thons?|crevettes?|jambons?|saucisses?|dindes?|agneaux?)\b/.test(text)) return "Boucherie & poissonnerie";
  if (/\b(laits?|cremes?|beurres?|fromages?|yaourts?|oeufs?|parmesans?|chevres?|gruyeres?|mozzarellas?|œufs?)\b/.test(text)) return "Produits frais";
  if (/\b(pains?|baguettes?|croissants?|brioches?|viennoiseries?)\b/.test(text)) return "Boulangerie";
  if (/\b(surgel|glace)\b/.test(text)) return "Surgelés";
  if (/\b(jus|eau|cafe|the|biere|vin|boisson)\b/.test(text)) return "Boissons";
  if (/\b(farine|sucre|pates?|riz|huiles?|vinaigres?|sels?|poivres?|epices?|levures?|conserves?|lentilles?|pois chiche|noix|amandes?|chocolats?|miels?)\b/.test(text)) return "Épicerie";
  return "Autres";
}

function plannedIngredientItems() {
  const groupedIngredients = new Map();
  const previousState = new Map(shoppingItems
    .filter((item) => item.source === "planning")
    .map((item) => [item.planKey, { checked: item.checked, price: item.price }]));

  Object.values(weeklyPlan).forEach((slot) => {
    if (!slot || !slot.recipeId) return;
    const recipe = recipes.find((item) => item.id === slot.recipeId);
    if (!recipe) return;
    const servings = Number(slot.servings) || getBaseServings(recipe);
    (recipe.ingredients || []).forEach((ingredient) => {
      const scaled = scaleIngredient(ingredient, getBaseServings(recipe), servings).trim();
      const quantityMatch = scaled.match(INGREDIENT_QUANTITY_PATTERN);
      const quantity = quantityMatch ? parseIngredientQuantity(quantityMatch[2]) : null;
      const description = quantityMatch ? scaled.slice(quantityMatch[0].length).trim() : scaled;
      const planKey = normalizedIngredient(description);
      if (!planKey) return;
      const existing = groupedIngredients.get(planKey);
      if (existing && quantity !== null && existing.quantity !== null) {
        existing.quantity += quantity;
      } else if (!existing) {
        groupedIngredients.set(planKey, { quantity, description, text: scaled });
      }
    });
  });

  return Array.from(groupedIngredients.entries()).map(([planKey, ingredient]) => {
    const previous = previousState.get(planKey);
    return {
      id: crypto.randomUUID(),
      text: ingredient.quantity === null
        ? ingredient.text
        : `${formatIngredientQuantity(ingredient.quantity)} ${ingredient.description}`,
      checked: Boolean(previous && previous.checked),
      price: previous ? previous.price : "",
      source: "planning",
      planKey
    };
  });
}

function saveWeeklyPlan() {
  try {
    localStorage.setItem(WEEKLY_PLAN_KEY, JSON.stringify(weeklyPlan));
  } catch (error) {
    console.error("Impossible d’enregistrer le planning des repas.", error);
    showToast("Impossible d’enregistrer le planning sur cet appareil.");
    throw error;
  }
}

function rebuildPlanningShopping() {
  const previousShoppingItems = shoppingItems;
  shoppingItems = [
    ...shoppingItems.filter((item) => item.source !== "planning"),
    ...plannedIngredientItems()
  ];
  try {
    saveShopping();
  } catch (error) {
    shoppingItems = previousShoppingItems;
    throw error;
  }
  renderShopping();
}

function updatePlanningSlot(slotId, slot) {
  const previousPlan = weeklyPlan;
  const previousShoppingItems = shoppingItems;
  weeklyPlan = { ...weeklyPlan };
  if (slot) weeklyPlan[slotId] = slot;
  else delete weeklyPlan[slotId];

  try {
    saveWeeklyPlan();
    rebuildPlanningShopping();
    renderPlanning();
  } catch (error) {
    weeklyPlan = previousPlan;
    shoppingItems = previousShoppingItems;
    try {
      localStorage.setItem(WEEKLY_PLAN_KEY, JSON.stringify(weeklyPlan));
    } catch (rollbackError) {
      console.error("Impossible de rétablir le planning précédent.", rollbackError);
    }
    renderPlanning();
    renderShopping();
  }
}

function renderPlanning() {
  const container = document.getElementById("weekly-plan");
  if (!container) return;
  container.innerHTML = WEEK_DAYS.map((day) => `
    <section class="plan-day" aria-label="${day}">
      <h3>${day}</h3>
      ${MEALS.map((meal) => {
        const slotId = `${day}-${meal.id}`;
        const slot = weeklyPlan[slotId] || {};
        const recipe = recipes.find((item) => item.id === slot.recipeId);
        const servings = Number(slot.servings) || (recipe ? getBaseServings(recipe) : 2);
        const unavailableOption = slot.recipeId && !recipe
          ? `<option value="${escapeHtml(slot.recipeId)}" selected>Recette indisponible</option>`
          : "";
        return `
          <div class="plan-slot">
            <label class="field-label">${meal.label}
              <select data-plan-recipe="${slotId}" aria-label="${meal.label} — ${day}">
                <option value="">Choisir une recette…</option>
                ${unavailableOption}
                ${recipes.map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === slot.recipeId ? "selected" : ""}>${escapeHtml(item.title)}</option>`).join("")}
              </select>
            </label>
            <label class="field-label">Personnes
              <input data-plan-servings="${slotId}" type="number" min="1" max="100" step="1" value="${servings}" ${recipe ? "" : "disabled"} aria-label="Nombre de personnes — ${meal.label}, ${day}">
            </label>
          </div>`;
      }).join("")}
    </section>`).join("");
}

function copyShoppingList() {
  const remaining = shoppingItems.filter((item) => !item.checked);
  if (!remaining.length) {
    showToast("Aucun article restant à copier.");
    return;
  }
  const text = SHOPPING_AISLES.map((aisle) => {
    const items = remaining.filter((item) => (item.aisle || shoppingAisle(item.text)) === aisle);
    return items.length ? `${aisle}\n${items.map((item) => `☐ ${item.text}`).join("\n")}` : "";
  }).filter(Boolean).join("\n\n");

  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(
      () => showToast("Liste copiée : vous pouvez la coller dans WhatsApp ou Messenger."),
      (error) => {
        console.error("Impossible de copier la liste de courses.", error);
        showToast("Copie impossible. Vérifiez les autorisations du navigateur.");
      }
    );
    return;
  }

  const temporaryInput = document.createElement("textarea");
  temporaryInput.value = text;
  temporaryInput.setAttribute("readonly", "");
  temporaryInput.style.position = "fixed";
  temporaryInput.style.opacity = "0";
  document.body.appendChild(temporaryInput);
  let copied = false;
  try {
    temporaryInput.select();
    copied = document.execCommand("copy");
  } catch (error) {
    console.error("Impossible de copier la liste de courses.", error);
  } finally {
    temporaryInput.remove();
  }
  if (copied) showToast("Liste copiée : vous pouvez la coller dans WhatsApp ou Messenger.");
  else showToast("Copie impossible. Sélectionnez la liste et copiez-la manuellement.");
}

function renderShopping() {
  const list = document.getElementById("shopping-list");
  const groupedItems = SHOPPING_AISLES.map((aisle) => ({
    aisle,
    items: shoppingItems.filter((item) => (item.aisle || shoppingAisle(item.text)) === aisle)
  })).filter((group) => group.items.length);
  list.innerHTML = groupedItems.map(({ aisle, items }) => `
    <li class="shopping-aisle-heading">${aisle}</li>
    ${items.map((item) => `
      <li class="shopping-item${item.checked ? " checked" : ""}">
        <input type="checkbox" data-toggle-item="${escapeHtml(item.id)}" ${item.checked ? "checked" : ""} aria-label="Cocher ${escapeHtml(item.text)}">
        <span>${escapeHtml(item.text)}</span>
        <input class="shopping-item-price" data-item-price="${escapeHtml(item.id)}" type="number" min="0" step="0.01" inputmode="decimal" value="${item.price === "" || item.price == null ? "" : escapeHtml(item.price)}" placeholder="€" aria-label="Prix en euros pour ${escapeHtml(item.text)}">
        <button class="remove-item" data-remove-item="${escapeHtml(item.id)}" aria-label="Supprimer ${escapeHtml(item.text)}">×</button>
      </li>`).join("")}`).join("");
  list.querySelectorAll("[data-toggle-item]").forEach((input) => input.addEventListener("change", () => {
    const item = shoppingItems.find((entry) => entry.id === input.dataset.toggleItem);
    if (item) item.checked = input.checked;
    saveShopping();
    renderShopping();
  }));
  list.querySelectorAll("[data-remove-item]").forEach((button) => button.addEventListener("click", () => {
    shoppingItems = shoppingItems.filter((item) => item.id !== button.dataset.removeItem);
    saveShopping();
    renderShopping();
  }));
  list.querySelectorAll("[data-item-price]").forEach((input) => input.addEventListener("input", () => {
    const item = shoppingItems.find((entry) => entry.id === input.dataset.itemPrice);
    if (!item) return;
    const previousPrice = item.price;
    item.price = input.value === "" ? "" : Number(input.value);
    try {
      saveShopping();
    } catch (error) {
      item.price = previousPrice;
      input.value = previousPrice == null || previousPrice === "" ? "" : String(previousPrice);
    }
    updateShoppingTotal();
  }));
  const checkedCount = shoppingItems.filter((item) => item.checked).length;
  document.getElementById("shopping-count").textContent = shoppingItems.filter((item) => !item.checked).length;
  document.getElementById("shopping-progress").textContent = shoppingItems.length
    ? `${checkedCount} sur ${shoppingItems.length} article${shoppingItems.length > 1 ? "s" : ""} coché${shoppingItems.length > 1 ? "s" : ""}`
    : "Votre liste est prête à être remplie.";
  document.getElementById("shopping-empty").classList.toggle("hidden", shoppingItems.length !== 0);
  list.classList.toggle("hidden", shoppingItems.length === 0);
  updateShoppingTotal();
}

function setProductScannerStatus(message) {
  document.getElementById("product-scanner-status").textContent = message;
}

async function stopProductScanner() {
  if (!html5QrCode || !isProductScannerRunning) return true;
  try {
    await html5QrCode.stop();
    isProductScannerRunning = false;
    return true;
  } catch (error) {
    console.error("Impossible d’arrêter le scanner caméra.", error);
    setProductScannerStatus("Impossible d’arrêter la caméra. Vérifiez les permissions du navigateur.");
    showToast("La caméra n’a pas pu être arrêtée.");
    return false;
  }
}

async function lookupScannedProduct(barcode) {
  if (shoppingItems.some((item) => item.barcode === barcode)) {
    setProductScannerStatus("Cet article est déjà dans votre liste.");
    showToast("Cet article est déjà dans la liste de courses.");
    return false;
  }

  const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json?fields=product_name,product_name_fr,generic_name_fr,brands,categories_tags`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Open Food Facts a répondu ${response.status}.`);
  const result = await response.json();
  const product = result.product;
  const title = String(product?.product_name_fr || product?.product_name || product?.generic_name_fr || "").trim();
  if (result.status !== 1 || !title) {
    setProductScannerStatus("Produit introuvable dans Open Food Facts. Ajoutez-le manuellement.");
    showToast("Produit introuvable dans Open Food Facts. Vous pouvez l’ajouter manuellement.");
    return false;
  }

  const brand = String(product.brands || "").split(",")[0].trim();
  const text = brand && !title.toLocaleLowerCase("fr").includes(brand.toLocaleLowerCase("fr"))
    ? `${title} — ${brand}`
    : title;
  const previousShoppingItems = shoppingItems;
  shoppingItems = [...shoppingItems, {
    id: crypto.randomUUID(),
    text,
    checked: false,
    price: "",
    barcode,
    aisle: shoppingAisle(`${text} ${Array.isArray(product.categories_tags) ? product.categories_tags.join(" ") : ""}`)
  }];
  try {
    saveShopping();
  } catch {
    shoppingItems = previousShoppingItems;
    setProductScannerStatus("Produit reconnu, mais impossible de l’enregistrer dans la liste.");
    return false;
  }
  renderShopping();
  setProductScannerStatus(`${text} ajouté à la liste. Renseignez son prix en euros.`);
  showToast("Article reconnu et ajouté à la liste.");
  return true;
}

async function handleScannedBarcode(decodedText) {
  if (productLookupPending) return;
  productLookupPending = true;
  if (!await stopProductScanner()) {
    productLookupPending = false;
    return;
  }
  const barcode = String(decodedText || "").trim().replace(/\s/g, "");
  if (!/^\d{8,14}$/.test(barcode)) {
    setProductScannerStatus("Code-barres non reconnu. Scannez un code EAN/UPC.");
    showToast("Ce code n’est pas un code-barres produit compatible.");
    productLookupPending = false;
    return;
  }
  setProductScannerStatus("Code détecté. Recherche dans Open Food Facts…");
  try {
    await lookupScannedProduct(barcode);
  } catch (error) {
    console.error("La recherche du produit dans Open Food Facts a échoué.", error);
    setProductScannerStatus("Recherche indisponible. Vérifiez votre connexion puis réessayez.");
    showToast("Open Food Facts est indisponible. Réessayez ou ajoutez l’article manuellement.");
  } finally {
    productLookupPending = false;
  }
}

function loadHtml5Qrcode() {
  if (window.Html5Qrcode) return Promise.resolve(window.Html5Qrcode);
  if (html5QrCodeLoadPromise) return html5QrCodeLoadPromise;
  html5QrCodeLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = HTML5_QR_CODE_URL;
    script.async = true;
    script.onload = () => {
      if (window.Html5Qrcode) resolve(window.Html5Qrcode);
      else {
        html5QrCodeLoadPromise = null;
        reject(new Error("La bibliothèque html5-qrcode ne fournit pas son scanner."));
      }
    };
    script.onerror = () => {
      html5QrCodeLoadPromise = null;
      reject(new Error("La bibliothèque html5-qrcode n’a pas pu être téléchargée."));
    };
    document.head.appendChild(script);
  });
  return html5QrCodeLoadPromise;
}

async function startProductScanner() {
  const panel = document.getElementById("product-scanner-panel");
  const button = document.getElementById("start-product-scan");
  panel.classList.remove("hidden");
  button.disabled = true;
  if (!window.isSecureContext) {
    setProductScannerStatus("La caméra nécessite une page HTTPS ou localhost.");
    showToast("Le scan caméra nécessite une connexion HTTPS.");
    button.disabled = false;
    return;
  }
  try {
    const Html5Qrcode = await loadHtml5Qrcode();
    if (!document.getElementById("view-shopping").classList.contains("active")) return;
    if (!html5QrCode) html5QrCode = new Html5Qrcode("product-scanner-reader");
    if (isProductScannerRunning) return;
    setProductScannerStatus("Autorisez l’accès à la caméra pour scanner un code-barres.");
    await html5QrCode.start(
      { facingMode: "environment" },
      { fps: 10, qrbox: { width: 250, height: 150 } },
      handleScannedBarcode,
      () => {}
    );
    isProductScannerRunning = true;
    if (!document.getElementById("view-shopping").classList.contains("active")) {
      await stopProductScanner();
      panel.classList.add("hidden");
      return;
    }
    setProductScannerStatus("Caméra active. Placez le code-barres dans le cadre.");
  } catch (error) {
    console.error("Impossible de démarrer le scanner caméra.", error);
    const libraryFailed = /html5-qrcode/i.test(String(error?.message || ""));
    setProductScannerStatus(error?.name === "NotAllowedError"
      ? "Accès caméra refusé. Autorisez la caméra dans les réglages du navigateur."
      : libraryFailed
        ? "Le scanner n’a pas pu être chargé. Vérifiez votre connexion puis réessayez."
        : `Caméra indisponible : ${String(error?.message || "vérifiez les permissions")}`);
    showToast(error?.name === "NotAllowedError"
      ? "Autorisez l’accès caméra dans les réglages du navigateur."
      : libraryFailed
        ? "La bibliothèque de scan est indisponible. Réessayez plus tard."
        : "Impossible de démarrer la caméra. Vérifiez HTTPS et les permissions.");
  } finally {
    button.disabled = false;
  }
}

function getShoppingItemPrice(item) {
  if (item.price === "" || item.price == null) return null;
  const price = Number(String(item.price).replace(",", "."));
  return Number.isFinite(price) && price >= 0 ? price : null;
}

function updateShoppingTotal() {
  const prices = shoppingItems.map(getShoppingItemPrice).filter((price) => price !== null);
  const total = prices.reduce((sum, price) => sum + price, 0);
  document.getElementById("shopping-total").textContent = new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR"
  }).format(total);
  const itemCount = shoppingItems.length;
  const note = prices.length
    ? `Prix renseigné pour ${prices.length} article${prices.length > 1 ? "s" : ""} sur ${itemCount}.`
    : itemCount
      ? "Renseignez le prix de vos articles pour estimer le panier."
      : "Ajoutez les prix pour estimer le montant avant la caisse.";
  document.getElementById("shopping-total-note").textContent = note;
}

function linesFrom(text) {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function stepsFrom(text) {
  return text.split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !/^\d+$/.test(line))
    .map((line) => line.replace(/^\d+\s*[.):\-]\s*/, "").trim())
    .filter(Boolean);
}

function makeRecipe(data, extra = {}) {
  return {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    title: data.title.trim(),
    category: data.category || "Plats",
    servings: Number(data.servings) || 4,
    prepTime: Number(data.prepTime) || 0,
    cookTime: Number(data.cookTime) || 0,
    description: (data.description || "").trim(),
    ingredients: linesFrom(data.ingredients || ""),
    instructions: stepsFrom(data.instructions || ""),
    variants: (data.variants || "").trim(),
    videoUrl: (data.videoUrl || "").trim(),
    ...extra
  };
}

function hasValidVideoUrl(data) {
  if (!data.videoUrl.trim()) return true;
  if (getVideoEmbed(data.videoUrl)) return true;
  showToast("Ajoutez un lien de vidéo YouTube ou TikTok pris en charge.");
  return false;
}

document.querySelectorAll("[data-view]").forEach((button) => button.addEventListener("click", () => goTo(button.dataset.view)));
document.querySelectorAll("[data-go]").forEach((button) => button.addEventListener("click", () => goTo(button.dataset.go)));
document.querySelector('[data-action="export"]').addEventListener("click", exportNotebook);
document.getElementById("recipe-search").addEventListener("input", renderRecipes);
document.querySelectorAll(".filter-chip").forEach((button) => button.addEventListener("click", () => {
  selectedCategory = button.dataset.category;
  document.querySelectorAll(".filter-chip").forEach((chip) => chip.classList.toggle("selected", chip === button));
  renderRecipes();
}));

document.getElementById("recipe-photo").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    selectedPhoto = await resizePhotoFile(file);
    const photoUrlInput = document.getElementById("photo-url");
    photoUrlInput.value = "";
    setPhotoPreview(document.getElementById("photo-preview"), selectedPhoto, () => { selectedPhoto = ""; });
  } catch (error) {
    showToast(error.message || "Cette photo n’a pas pu être traitée.");
  } finally {
    event.target.value = "";
  }
});

document.getElementById("photo-url").addEventListener("input", (event) => {
  selectedPhoto = "";
  if (!event.currentTarget.value.trim()) resetPhotoPreview(document.getElementById("photo-preview"));
});
document.getElementById("photo-url").addEventListener("change", (event) => {
  const input = event.currentTarget;
  const value = input.value.trim();
  if (!value) {
    resetPhotoPreview(document.getElementById("photo-preview"));
    return;
  }
  const source = safeUrl(value);
  if (!source) {
    showToast("Collez une URL d’image valide en http ou https.");
    return;
  }
  selectedPhoto = "";
  setPhotoPreview(document.getElementById("photo-preview"), source, () => {
    if (input.value.trim() === value) input.value = "";
    selectedPhoto = "";
  });
});

document.getElementById("import-recipe-photo").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    selectedImportPhoto = await resizePhotoFile(file);
    const photoUrlInput = document.querySelector('#import-form [name="photoUrl"]');
    photoUrlInput.value = "";
    setPhotoPreview(document.getElementById("import-photo-preview"), selectedImportPhoto, () => { selectedImportPhoto = ""; });
  } catch (error) {
    showToast(error.message || "Cette photo n’a pas pu être traitée.");
  } finally {
    event.target.value = "";
  }
});

document.querySelector('#import-form [name="photoUrl"]').addEventListener("input", (event) => {
  selectedImportPhoto = "";
  if (!event.currentTarget.value.trim()) resetPhotoPreview(document.getElementById("import-photo-preview"));
});
document.querySelector('#import-form [name="photoUrl"]').addEventListener("change", (event) => {
  const input = event.currentTarget;
  const value = input.value.trim();
  if (!value) {
    resetPhotoPreview(document.getElementById("import-photo-preview"));
    return;
  }
  const source = safeUrl(value);
  if (!source) {
    showToast("Collez une URL d’image valide en http ou https.");
    return;
  }
  selectedImportPhoto = "";
  setPhotoPreview(document.getElementById("import-photo-preview"), source, () => {
    if (input.value.trim() === value) input.value = "";
    selectedImportPhoto = "";
  });
});

document.getElementById("recipe-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.currentTarget).entries());
  if (!hasValidVideoUrl(data)) return;
  const photoUrl = data.photoUrl.trim();
  const photo = photoUrl ? safeUrl(photoUrl) : selectedPhoto;
  if (photoUrl && !photo) {
    showToast("Collez une URL d’image valide en http ou https.");
    return;
  }
  const recipe = makeRecipe(data, { photo });
  recipes.unshift(recipe);
  const { cloudSyncFailed, localCacheFailed, cloudSyncError } = await persistNewRecipe(recipe);
  event.currentTarget.reset();
  selectedPhoto = "";
  resetPhotoPreview(document.getElementById("photo-preview"));
  goTo("recipes");
  showToast(cloudSyncFailed
    ? `Recette non partagée; la copie locale est conservée si possible. ${publicationErrorMessage(cloudSyncError)}`
    : localCacheFailed
    ? "Recette partagée, mais non mise en cache sur cet appareil."
    : "Votre recette a rejoint le carnet partagé !");
});

document.getElementById("import-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.currentTarget).entries());
  if (!hasValidVideoUrl(data)) return;
  if (data.sourceUrl && !safeUrl(data.sourceUrl)) {
    showToast("Le lien doit commencer par http:// ou https://.");
    return;
  }
  const photoUrl = data.photoUrl.trim();
  const photo = photoUrl ? safeUrl(photoUrl) : selectedImportPhoto;
  if (photoUrl && !photo) {
    showToast("Collez une URL d’image valide en http ou https.");
    return;
  }
  const recipe = makeRecipe(data, { sourceUrl: safeUrl(data.sourceUrl), photo });
  recipes.unshift(recipe);
  const { cloudSyncFailed, localCacheFailed, cloudSyncError } = await persistNewRecipe(recipe);
  event.currentTarget.reset();
  selectedImportPhoto = "";
  resetPhotoPreview(document.getElementById("import-photo-preview"));
  goTo("recipes");
  showToast(cloudSyncFailed
    ? `Recette non partagée; la copie locale est conservée si possible. ${publicationErrorMessage(cloudSyncError)}`
    : localCacheFailed
    ? "Recette partagée, mais non mise en cache sur cet appareil."
    : "Recette importée dans le carnet partagé !");
});

document.getElementById("shopping-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  const text = String(data.get("item")).trim();
  if (!text) return;
  const rawPrice = String(data.get("price") || "").trim();
  const price = rawPrice ? Number(rawPrice.replace(",", ".")) : "";
  if (rawPrice && (!Number.isFinite(price) || price < 0)) {
    showToast("Indiquez un prix valide, égal ou supérieur à 0 €.");
    return;
  }
  shoppingItems.push({ id: crypto.randomUUID(), text, checked: false, price });
  saveShopping();
  event.currentTarget.reset();
  renderShopping();
});

document.getElementById("start-product-scan").addEventListener("click", startProductScanner);
document.getElementById("stop-product-scan").addEventListener("click", async () => {
  const stopped = await stopProductScanner();
  if (stopped) document.getElementById("product-scanner-panel").classList.add("hidden");
});

document.getElementById("weekly-plan").addEventListener("change", (event) => {
  const target = event.target;
  if (target.matches("[data-plan-recipe]")) {
    const slotId = target.dataset.planRecipe;
    const previousSlot = weeklyPlan[slotId];
    if (!target.value) {
      updatePlanningSlot(slotId, null);
      return;
    }
    const recipe = recipes.find((item) => item.id === target.value);
    if (!recipe) return;
    const servings = previousSlot?.recipeId === recipe.id
      ? Number(previousSlot.servings) || getBaseServings(recipe)
      : getBaseServings(recipe);
    updatePlanningSlot(slotId, { recipeId: recipe.id, servings });
    return;
  }
  if (target.matches("[data-plan-servings]")) {
    const slotId = target.dataset.planServings;
    const currentSlot = weeklyPlan[slotId];
    const servings = Number(target.value);
    if (!currentSlot || !Number.isInteger(servings) || servings < 1 || servings > 100) {
      showToast("Indiquez un nombre de personnes compris entre 1 et 100.");
      renderPlanning();
      return;
    }
    updatePlanningSlot(slotId, { ...currentSlot, servings });
  }
});

document.getElementById("copy-shopping-list").addEventListener("click", copyShoppingList);
document.getElementById("clear-checked").addEventListener("click", () => {
  shoppingItems = shoppingItems.filter((item) => !item.checked);
  saveShopping();
  renderShopping();
});
document.getElementById("dialog-close").addEventListener("click", () => document.getElementById("recipe-dialog").close());
document.getElementById("recipe-dialog").addEventListener("click", (event) => {
  if (event.target === event.currentTarget) event.currentTarget.close();
});
document.getElementById("cancel-recipe-edit").addEventListener("click", () => {
  editingRecipeId = null;
  document.getElementById("recipe-edit-panel").classList.add("hidden");
  document.getElementById("recipe-detail").classList.remove("hidden");
  document.getElementById("recipe-dialog").setAttribute("aria-labelledby", "dialog-title");
});
document.getElementById("edit-recipe-form").addEventListener("submit", saveEditedRecipe);
document.getElementById("admin-toggle").addEventListener("click", () => {
  const isOpen = document.getElementById("admin-toggle").getAttribute("aria-expanded") === "true";
  setAdminPanelOpen(!isOpen);
});
document.getElementById("owner-login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  const email = String(formData.get("email") || "").trim();
  const password = String(formData.get("password") || "");
  if (!isOwnerEmail(email)) {
    showToast("Cette adresse ne correspond pas au compte propriétaire configuré.");
    return;
  }
  try {
    const credential = await signInWithEmailAndPassword(auth, email, password);
    isOwner = isOwnerEmail(credential.user.email);
    updateOwnerControls();
    event.currentTarget.reset();
  } catch (error) {
    console.error("La connexion propriétaire a échoué.", error);
    showToast("Connexion impossible. Vérifiez le compte Firebase et son mot de passe.");
  }
});
document.getElementById("owner-logout-button").addEventListener("click", async () => {
  try {
    await signOut(auth);
  } catch (error) {
    console.error("La déconnexion Firebase a échoué.", error);
    showToast("La déconnexion n’a pas abouti.");
  }
});
document.getElementById("sync-local-button").addEventListener("click", publishLocalRecipes);
document.getElementById("recipe-dialog").addEventListener("close", () => {
  if (stopReviewsListener) stopReviewsListener();
  stopReviewsListener = null;
  activeRecipeId = null;
});

onAuthStateChanged(auth, (user) => {
  const wasOwner = isOwner;
  isOwner = isOwnerEmail(user?.email);
  updateOwnerControls();
  if (wasOwner !== isOwner && activeRecipeId) {
    const activeRecipe = recipes.find((item) => item.id === activeRecipeId);
    if (activeRecipe) refreshActiveRecipe(activeRecipe);
  }
});
startRecipeSync();

renderRecipes();
renderPlanning();
renderShopping();
