const firebaseVersion = "11.0.2";
const categories = [
  { name: "Alimentation", icon: "🛒", type: "expense" },
  { name: "Logement", icon: "⌂", type: "expense" },
  { name: "Transport", icon: "🚲", type: "expense" },
  { name: "Loisirs", icon: "☀", type: "expense" },
  { name: "Santé", icon: "✚", type: "expense" },
  { name: "Shopping", icon: "♡", type: "expense" },
  { name: "Salaire", icon: "↙", type: "income" },
  { name: "Autre revenu", icon: "✧", type: "income" }
];

const today = new Date();
const currency = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 2 });
const monthName = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" });
const dateLabel = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long" });
const authScreen = document.querySelector("#auth-screen");
const appShell = document.querySelector("#app-shell");
const authForm = document.querySelector("#auth-form");
const authMessage = document.querySelector("#auth-message");
const authSubmit = document.querySelector("#auth-submit");
const authModeToggle = document.querySelector("#auth-mode-toggle");
const passwordReset = document.querySelector("#password-reset");
const monthFilter = document.querySelector("#month-filter");
const categoryFilter = document.querySelector("#category-filter");
const transactionForm = document.querySelector("#transaction-form");
const goalForm = document.querySelector("#goal-form");
const importFile = document.querySelector("#import-file");

let auth = null;
let db = null;
let sdk = null;
let activeUser = null;
let creatingAccount = false;
let transactionSubmitting = false;
let transactions = [];
let goals = [];
let unsubscribeTransactions = null;
let unsubscribeGoals = null;

function localDateString(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function parseLocalDate(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = parseLocalDate(value);
  return localDateString(parsed) === value;
}

function setMessage(element, message, isError) {
  element.textContent = message;
  element.classList.toggle("error", Boolean(isError));
}

function setAuthMessage(message, isError = false) {
  setMessage(authMessage, message, isError);
}

function setAppMessage(message, isError = false) {
  const element = document.querySelector("#app-message");
  element.hidden = !message;
  setMessage(element, message, isError);
}

function setGoalMessage(message, isError = false) {
  setMessage(document.querySelector("#goal-message"), message, isError);
}

function firebaseErrorMessage(error) {
  const messages = {
    "auth/invalid-email": "Cette adresse e-mail n’est pas valide.",
    "auth/user-disabled": "Ce compte a été désactivé.",
    "auth/user-not-found": "Aucun compte ne correspond à cette adresse.",
    "auth/wrong-password": "Mot de passe incorrect.",
    "auth/invalid-credential": "Adresse e-mail ou mot de passe incorrect.",
    "auth/email-already-in-use": "Cette adresse e-mail possède déjà un compte.",
    "auth/weak-password": "Choisissez un mot de passe d’au moins 6 caractères.",
    "auth/too-many-requests": "Trop de tentatives. Réessayez un peu plus tard.",
    "auth/network-request-failed": "Connexion impossible. Vérifiez votre accès à Internet."
  };
  return messages[error.code] || "Une erreur est survenue. Réessayez.";
}

function updateAuthMode() {
  document.querySelector("#auth-title").textContent = creatingAccount ? "Créez votre espace privé" : "Ravi de vous retrouver";
  document.querySelector("#auth-password").autocomplete = creatingAccount ? "new-password" : "current-password";
  authSubmit.textContent = creatingAccount ? "Créer mon compte" : "Se connecter";
  authModeToggle.textContent = creatingAccount ? "J’ai déjà un compte" : "Créer un compte";
  passwordReset.hidden = creatingAccount;
}

function userCollection(name) {
  if (!activeUser) throw new Error("Aucun utilisateur connecté.");
  return sdk.collection(db, "users", activeUser.uid, name);
}

function stopUserSubscriptions() {
  if (unsubscribeTransactions) unsubscribeTransactions();
  if (unsubscribeGoals) unsubscribeGoals();
  unsubscribeTransactions = null;
  unsubscribeGoals = null;
}

function renderProfile(user) {
  const email = user.email || "Compte personnel";
  const username = email.split("@")[0];
  const firstName = username === "ben97442" ? "Bernard" : username;
  document.querySelector("#profile-name").textContent = firstName;
  document.querySelector("#profile-email").textContent = email;
  document.querySelector("#welcome-name").textContent = firstName;
  document.querySelector(".avatar").textContent = firstName.charAt(0).toLocaleUpperCase("fr-FR") || "M";
}

function subscribeToUserData(user) {
  activeUser = user;
  transactions = [];
  goals = [];
  render();
  stopUserSubscriptions();
  unsubscribeTransactions = sdk.onSnapshot(userCollection("transactions"), (snapshot) => {
    if (!activeUser || activeUser.uid !== user.uid) return;
    transactions = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
    refreshMonthOptions();
    render();
  }, (error) => {
    if (!activeUser || activeUser.uid !== user.uid) return;
    console.error("Erreur de synchronisation des transactions.", error);
    setAppMessage("Impossible de synchroniser les transactions. Vérifiez les règles Firestore.", true);
  });
  unsubscribeGoals = sdk.onSnapshot(userCollection("goals"), (snapshot) => {
    if (!activeUser || activeUser.uid !== user.uid) return;
    goals = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
    renderGoals();
  }, (error) => {
    if (!activeUser || activeUser.uid !== user.uid) return;
    console.error("Erreur de synchronisation des objectifs.", error);
    setGoalMessage("Impossible de synchroniser les objectifs. Vérifiez les règles Firestore.", true);
  });
}

async function seedExamples(userId) {
  const batch = sdk.writeBatch(db);
  const transactionCollection = sdk.collection(db, "users", userId, "transactions");
  const goalCollection = sdk.collection(db, "users", userId, "goals");
  const currentMonth = today.getMonth();
  const transactionData = [
    { id: "demo-salary", title: "Salaire", amount: 2450, type: "income", category: "Salaire", date: localDateString(new Date(today.getFullYear(), currentMonth, 2)) },
    { id: "demo-groceries", title: "Courses du marché", amount: 68.4, type: "expense", category: "Alimentation", date: localDateString(new Date(today.getFullYear(), currentMonth, 4)) },
    { id: "demo-rent", title: "Loyer", amount: 780, type: "expense", category: "Logement", date: localDateString(new Date(today.getFullYear(), currentMonth, 5)) },
    { id: "demo-transit", title: "Abonnement transport", amount: 42.5, type: "expense", category: "Transport", date: localDateString(new Date(today.getFullYear(), currentMonth, 8)) },
    { id: "demo-dinner", title: "Restaurant entre amis", amount: 36, type: "expense", category: "Loisirs", date: localDateString(new Date(today.getFullYear(), currentMonth, 10)) }
  ];
  const goalData = [
    { id: "demo-travel", name: "Voyage au soleil", target: 2000, saved: 1250, icon: "✈" },
    { id: "demo-home", name: "Mon chez-moi", target: 6000, saved: 3600, icon: "⌂" },
    { id: "demo-emergency", name: "Fonds de secours", target: 1500, saved: 800, icon: "♧" }
  ];
  transactionData.forEach(({ id, ...data }) => {
    batch.set(sdk.doc(transactionCollection, id), { ...data, isExample: true });
  });
  goalData.forEach(({ id, ...data }) => {
    batch.set(sdk.doc(goalCollection, id), { ...data, isExample: true });
  });
  await batch.commit();
}

async function initializeFirebase() {
  const config = window.MON_BUDGET_FIREBASE_CONFIG;
  const requiredKeys = ["apiKey", "authDomain", "projectId", "appId"];
  const missingKeys = requiredKeys.filter((key) => !config || !config[key] || String(config[key]).startsWith("REMPLACER"));
  if (missingKeys.length > 0) {
    setAuthMessage(`Configurez Firebase dans firebase-config.js (${missingKeys.join(", ")}).`, true);
    return;
  }
  try {
    const appSdk = await import(`https://www.gstatic.com/firebasejs/${firebaseVersion}/firebase-app.js`);
    const authSdk = await import(`https://www.gstatic.com/firebasejs/${firebaseVersion}/firebase-auth.js`);
    const firestoreSdk = await import(`https://www.gstatic.com/firebasejs/${firebaseVersion}/firebase-firestore.js`);
    sdk = { ...appSdk, ...authSdk, ...firestoreSdk };
    const app = appSdk.initializeApp(config);
    auth = authSdk.getAuth(app);
    db = firestoreSdk.getFirestore(app);
    authSdk.onAuthStateChanged(auth, (user) => {
      stopUserSubscriptions();
      activeUser = user;
      if (!user) {
        transactions = [];
        goals = [];
        appShell.hidden = true;
        authScreen.hidden = false;
        setAppMessage("");
        return;
      }
      authScreen.hidden = true;
      appShell.hidden = false;
      renderProfile(user);
      setAppMessage("");
      subscribeToUserData(user);
    }, (error) => {
      console.error("Erreur d’authentification Firebase.", error);
      setAuthMessage(firebaseErrorMessage(error), true);
    });
  } catch (error) {
    console.error("Impossible d’initialiser Firebase.", error);
    setAuthMessage("Firebase n’est pas joignable. Ouvrez l’application depuis un serveur HTTPS ou localhost et vérifiez votre configuration.", true);
  }
}

function setupCategories() {
  const categorySelect = document.querySelector("#transaction-category");
  for (const type of ["expense", "income"]) {
    const group = document.createElement("optgroup");
    group.label = type === "expense" ? "Dépenses" : "Revenus";
    categories.filter((category) => category.type === type).forEach((category) => {
      const option = document.createElement("option");
      option.value = category.name;
      option.textContent = category.name;
      group.append(option);
    });
    categorySelect.append(group);
  }
  categories.forEach((category) => {
    const option = document.createElement("option");
    option.value = category.name;
    option.textContent = category.name;
    categoryFilter.append(option);
  });
  document.querySelector("#transaction-date").value = localDateString(today);
}

function transactionsForMonth(key) {
  return transactions.filter((transaction) => transaction.date.slice(0, 7) === key);
}

function sumFor(items, type) {
  return items.reduce((total, transaction) => total + (transaction.type === type ? transaction.amount : 0), 0);
}

function renderSummary(items) {
  const income = sumFor(items, "income");
  const expenses = sumFor(items, "expense");
  const balance = income - expenses;
  document.querySelector("#balance-total").textContent = currency.format(balance);
  document.querySelector("#balance-total").classList.toggle("negative", balance < 0);
  document.querySelector("#income-total").textContent = currency.format(income);
  document.querySelector("#expense-total").textContent = currency.format(expenses);
  document.querySelector("#saving-total").textContent = currency.format(Math.max(0, balance));
  document.querySelector("#saving-note").textContent = balance > 0 ? `${Math.round(balance / Math.max(income, 1) * 100)} % de vos revenus` : "Votre capacité d’épargne";
}

function renderTransactions() {
  const list = document.querySelector("#transaction-list");
  const monthItems = transactionsForMonth(monthFilter.value)
    .filter((transaction) => categoryFilter.value === "all" || transaction.category === categoryFilter.value)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  list.replaceChildren();
  if (monthItems.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = categoryFilter.value === "all" ? "Aucune transaction pour ce mois." : "Aucune opération dans cette catégorie.";
    list.append(empty);
    return;
  }
  monthItems.slice(0, 5).forEach((transaction) => {
    const category = categories.find((item) => item.name === transaction.category);
    const row = document.createElement("article");
    row.className = "transaction-row";
    const icon = document.createElement("span");
    icon.className = "transaction-icon";
    icon.textContent = category ? category.icon : "•";
    icon.setAttribute("aria-hidden", "true");
    const detail = document.createElement("div");
    const title = document.createElement("div");
    title.className = "transaction-name";
    title.textContent = transaction.title;
    const meta = document.createElement("div");
    meta.className = "transaction-meta";
    meta.textContent = `${transaction.category} · ${dateLabel.format(parseLocalDate(transaction.date))}`;
    detail.append(title, meta);
    const amount = document.createElement("span");
    amount.className = `transaction-amount${transaction.type === "income" ? " income" : ""}`;
    amount.textContent = `${transaction.type === "income" ? "+" : "−"}${currency.format(transaction.amount)}`;
    const deleteButton = document.createElement("button");
    deleteButton.className = "transaction-delete-button";
    deleteButton.type = "button";
    deleteButton.dataset.transactionId = transaction.id;
    deleteButton.textContent = "🗑";
    deleteButton.setAttribute("aria-label", `Supprimer la transaction ${transaction.title}`);
    deleteButton.title = "Supprimer cette transaction";
    row.append(icon, detail, amount, deleteButton);
    list.append(row);
  });
}

function renderChart() {
  const width = 620;
  const height = 180;
  const chartTop = 12;
  const chartBottom = 148;
  const chartLeft = 34;
  const chartRight = 605;
  const dates = Array.from({ length: 6 }, (_, index) => new Date(today.getFullYear(), today.getMonth() - 5 + index, 1));
  const values = dates.map((date) => {
    const items = transactionsForMonth(monthKey(date));
    return { income: sumFor(items, "income"), expense: sumFor(items, "expense") };
  });
  const maxValue = Math.max(100, ...values.flatMap((item) => [item.income, item.expense]));
  const scaleMax = Math.ceil(maxValue / 500) * 500;
  const groupWidth = (chartRight - chartLeft) / dates.length;
  let svg = `<svg viewBox="0 0 ${width} ${height}" aria-hidden="true">`;
  for (let step = 0; step <= 3; step += 1) {
    const y = chartTop + ((chartBottom - chartTop) / 3) * step;
    const amount = Math.round(scaleMax - (scaleMax / 3) * step);
    svg += `<line class="gridline" x1="${chartLeft}" y1="${y}" x2="${chartRight}" y2="${y}"></line><text x="0" y="${y + 3}">${amount >= 1000 ? `${(amount / 1000).toLocaleString("fr-FR")}k` : amount}</text>`;
  }
  dates.forEach((date, index) => {
    const center = chartLeft + groupWidth * index + groupWidth / 2;
    const incomeHeight = (values[index].income / scaleMax) * (chartBottom - chartTop);
    const expenseHeight = (values[index].expense / scaleMax) * (chartBottom - chartTop);
    svg += `<rect x="${center - 13}" y="${chartBottom - incomeHeight}" width="12" height="${incomeHeight}" rx="3" fill="#8068e5"></rect>`;
    svg += `<rect x="${center + 2}" y="${chartBottom - expenseHeight}" width="12" height="${expenseHeight}" rx="3" fill="#c6bcf3"></rect>`;
    svg += `<text x="${center}" y="169" text-anchor="middle">${new Intl.DateTimeFormat("fr-FR", { month: "short" }).format(date).replace(".", "")}</text>`;
  });
  svg += "</svg>";
  document.querySelector("#budget-chart").innerHTML = svg;
}

function render() {
  const key = monthFilter.value || monthKey(today);
  renderSummary(transactionsForMonth(key));
  renderTransactions();
  renderChart();
}

function refreshMonthOptions() {
  const selected = monthFilter.value || monthKey(today);
  const monthSet = new Map();
  for (let offset = 0; offset < 12; offset += 1) {
    const date = new Date(today.getFullYear(), today.getMonth() - offset, 1);
    monthSet.set(monthKey(date), monthName.format(date));
  }
  transactions.forEach((transaction) => {
    const date = parseLocalDate(transaction.date);
    monthSet.set(monthKey(date), monthName.format(date));
  });
  monthFilter.replaceChildren();
  [...monthSet.entries()].sort(([a], [b]) => b.localeCompare(a)).forEach(([key, label]) => {
    const option = document.createElement("option");
    option.value = key;
    option.textContent = label.charAt(0).toLocaleUpperCase("fr-FR") + label.slice(1);
    monthFilter.append(option);
  });
  monthFilter.value = monthSet.has(selected) ? selected : monthKey(today);
}

function renderGoals() {
  const list = document.querySelector("#goals-list");
  list.replaceChildren();
  if (goals.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = "Aucun objectif pour le moment. Ajoutez-en un ci-dessus.";
    list.append(empty);
    return;
  }
  goals.slice().sort((a, b) => a.name.localeCompare(b.name, "fr")).forEach((goal, index) => {
    const item = document.createElement("article");
    item.className = "goal-item";
    const icon = document.createElement("span");
    icon.className = `goal-emoji ${["goal-purple", "goal-green", "goal-orange"][index % 3]}`;
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = goal.icon || "◎";
    const info = document.createElement("div");
    info.className = "goal-info";
    const titleRow = document.createElement("div");
    titleRow.className = "goal-title-row";
    const title = document.createElement("strong");
    title.textContent = goal.name;
    const amounts = document.createElement("span");
    amounts.textContent = `${currency.format(goal.saved)} / ${currency.format(goal.target)}`;
    titleRow.append(title, amounts);
    const track = document.createElement("div");
    track.className = `progress-track ${index % 3 === 1 ? "green-progress" : index % 3 === 2 ? "orange-progress" : ""}`;
    const progress = document.createElement("span");
    progress.style.width = `${Math.min(100, Math.max(0, goal.saved / goal.target * 100))}%`;
    track.append(progress);
    const note = document.createElement("small");
    const remaining = Math.max(0, goal.target - goal.saved);
    note.textContent = remaining === 0 ? "Objectif atteint, bravo !" : `Encore ${currency.format(remaining)} pour y arriver.`;
    info.append(titleRow, track, note);
    const actions = document.createElement("div");
    actions.className = "goal-actions";
    const contributionForm = document.createElement("form");
    contributionForm.className = "goal-contribution-form";
    contributionForm.dataset.goalId = goal.id;
    const contributionInput = document.createElement("input");
    contributionInput.type = "number";
    contributionInput.min = "0.01";
    contributionInput.step = "0.01";
    contributionInput.name = "amount";
    contributionInput.placeholder = "€";
    contributionInput.setAttribute("aria-label", `Ajouter une somme à ${goal.name}`);
    contributionInput.required = true;
    const addButton = document.createElement("button");
    addButton.className = "goal-add-button";
    addButton.type = "submit";
    addButton.textContent = "+";
    addButton.setAttribute("aria-label", `Ajouter à l’objectif ${goal.name}`);
    contributionForm.append(contributionInput, addButton);
    const deleteButton = document.createElement("button");
    deleteButton.className = "goal-delete-button";
    deleteButton.type = "button";
    deleteButton.dataset.goalId = goal.id;
    deleteButton.textContent = "×";
    deleteButton.setAttribute("aria-label", `Supprimer l’objectif ${goal.name}`);
    actions.append(contributionForm, deleteButton);
    item.append(icon, info, actions);
    list.append(item);
  });
}

function showCategoryOptions() {
  const type = document.querySelector("#transaction-type").value;
  const matching = categories.filter((category) => category.type === type);
  const select = document.querySelector("#transaction-category");
  select.replaceChildren();
  matching.forEach((category) => {
    const option = document.createElement("option");
    option.value = category.name;
    option.textContent = category.name;
    select.append(option);
  });
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  if (!auth || !sdk) {
    setAuthMessage("Configurez Firebase avant de vous connecter.", true);
    return;
  }
  const data = new FormData(authForm);
  const email = String(data.get("email")).trim();
  const password = String(data.get("password"));
  authSubmit.disabled = true;
  setAuthMessage("");
  try {
    if (creatingAccount) {
      const credential = await sdk.createUserWithEmailAndPassword(auth, email, password);
      try {
        await seedExamples(credential.user.uid);
      } catch (error) {
        console.error("Compte créé, mais les exemples n’ont pas pu être ajoutés.", error);
        setAppMessage("Compte créé. Les règles Firestore empêchent le chargement des exemples.", true);
      }
    } else {
      await sdk.signInWithEmailAndPassword(auth, email, password);
    }
  } catch (error) {
    console.error("Échec de l’authentification.", error);
    setAuthMessage(firebaseErrorMessage(error), true);
  } finally {
    authSubmit.disabled = false;
  }
}

async function handlePasswordReset() {
  if (!auth || !sdk) {
    setAuthMessage("Configurez Firebase avant de réinitialiser votre mot de passe.", true);
    return;
  }
  const email = document.querySelector("#auth-email").value.trim();
  if (!email) {
    setAuthMessage("Saisissez votre adresse e-mail pour recevoir un lien de réinitialisation.", true);
    return;
  }
  try {
    await sdk.sendPasswordResetEmail(auth, email);
    setAuthMessage("Si un compte existe pour cette adresse, un e-mail de réinitialisation a été envoyé.");
  } catch (error) {
    console.error("Échec de l’envoi du lien de réinitialisation.", error);
    setAuthMessage(firebaseErrorMessage(error), true);
  }
}

async function handleTransactionSubmit(event) {
  event.preventDefault();
  if (!activeUser || transactionSubmitting) return;
  const data = new FormData(transactionForm);
  const amount = Number(data.get("amount"));
  const title = String(data.get("title")).trim();
  const date = String(data.get("date"));
  const type = String(data.get("type"));
  const category = categories.find((item) => item.name === data.get("category") && item.type === type);
  if (!title || title.length > 60 || !Number.isFinite(amount) || amount <= 0 || !isValidDate(date) || !category) {
    setMessage(document.querySelector("#form-message"), "Vérifiez les informations saisies.", true);
    return;
  }
  const submitButton = transactionForm.querySelector(".submit-button");
  const formMessage = document.querySelector("#form-message");
  transactionSubmitting = true;
  submitButton.disabled = true;
  setAppMessage("");
  setMessage(formMessage, "");
  try {
    await sdk.addDoc(userCollection("transactions"), { title, amount, type, category: category.name, date, isExample: false });
    transactionForm.reset();
    document.querySelector("#transaction-date").value = localDateString(today);
    showCategoryOptions();
    setAppMessage("Transaction ajoutée !");
  } catch (error) {
    console.error("Impossible d’ajouter la transaction.", error);
    setMessage(formMessage, "Impossible d’enregistrer la transaction. Vérifiez votre connexion et les règles Firestore.", true);
  } finally {
    transactionSubmitting = false;
    submitButton.disabled = false;
  }
}

async function handleGoalSubmit(event) {
  event.preventDefault();
  if (!activeUser) return;
  const data = new FormData(goalForm);
  const name = String(data.get("name")).trim();
  const target = Number(data.get("target"));
  const saved = Number(data.get("saved") || 0);
  if (!name || name.length > 60 || !Number.isFinite(target) || target <= 0 || !Number.isFinite(saved) || saved < 0 || saved > target) {
    setGoalMessage("Vérifiez le nom et les montants de l’objectif.", true);
    return;
  }
  try {
    await sdk.addDoc(userCollection("goals"), { name, target, saved, icon: "◎", isExample: false });
    goalForm.reset();
    document.querySelector("#goal-saved").value = "0";
    setGoalMessage("Objectif ajouté et synchronisé.");
  } catch (error) {
    console.error("Impossible d’ajouter l’objectif.", error);
    setGoalMessage("Impossible d’enregistrer l’objectif. Vérifiez votre connexion et les règles Firestore.", true);
  }
}

async function handleGoalListSubmit(event) {
  const contributionForm = event.target.closest(".goal-contribution-form");
  if (!contributionForm || !activeUser) return;
  event.preventDefault();
  const amount = Number(new FormData(contributionForm).get("amount"));
  const goal = goals.find((item) => item.id === contributionForm.dataset.goalId);
  if (!goal || !Number.isFinite(amount) || amount <= 0) {
    setGoalMessage("Saisissez un montant valide.", true);
    return;
  }
  try {
    const goalReference = sdk.doc(userCollection("goals"), goal.id);
    await sdk.runTransaction(db, async (transaction) => {
      const currentGoal = await transaction.get(goalReference);
      if (!currentGoal.exists()) throw new Error("Cet objectif n’existe plus.");
      const currentData = currentGoal.data();
      transaction.update(goalReference, {
        saved: Math.min(currentData.target, currentData.saved + amount),
        isExample: false
      });
    });
    setGoalMessage("Progression mise à jour et synchronisée.");
  } catch (error) {
    console.error("Impossible de mettre à jour l’objectif.", error);
    setGoalMessage("Impossible de mettre à jour l’objectif. Vérifiez les règles Firestore.", true);
  }
}

async function handleGoalListClick(event) {
  const button = event.target.closest(".goal-delete-button");
  if (!button || !activeUser) return;
  const goal = goals.find((item) => item.id === button.dataset.goalId);
  if (!goal || !window.confirm(`Supprimer l’objectif « ${goal.name} » ?`)) return;
  try {
    await sdk.deleteDoc(sdk.doc(userCollection("goals"), goal.id));
    setGoalMessage("Objectif supprimé.");
  } catch (error) {
    console.error("Impossible de supprimer l’objectif.", error);
    setGoalMessage("Impossible de supprimer l’objectif. Vérifiez les règles Firestore.", true);
  }
}

async function handleTransactionListClick(event) {
  const button = event.target.closest(".transaction-delete-button");
  if (!button || !activeUser || button.disabled) return;
  const transaction = transactions.find((item) => item.id === button.dataset.transactionId);
  if (!transaction || !window.confirm(`Supprimer la transaction « ${transaction.title} » ?`)) return;
  button.disabled = true;
  try {
    await sdk.deleteDoc(sdk.doc(userCollection("transactions"), transaction.id));
    setAppMessage("Transaction supprimée.");
  } catch (error) {
    console.error("Impossible de supprimer la transaction.", error);
    setAppMessage("Impossible de supprimer la transaction. Vérifiez votre connexion et les règles Firestore.", true);
  } finally {
    button.disabled = false;
  }
}

function clearLegacyExamples() {
  const legacyKey = "monbudget.transactions.v1";
  try {
    const saved = localStorage.getItem(legacyKey);
    if (!saved) return 0;
    const items = JSON.parse(saved);
    if (!Array.isArray(items)) return 0;
    const remaining = items.filter((item) => !String(item.id).startsWith("sample-"));
    const removed = items.length - remaining.length;
    if (remaining.length === 0) localStorage.removeItem(legacyKey);
    else localStorage.setItem(legacyKey, JSON.stringify(remaining));
    return removed;
  } catch (error) {
    console.error("Impossible de supprimer les exemples locaux précédents.", error);
    return 0;
  }
}

async function clearExampleData() {
  if (!activeUser || !window.confirm("Supprimer les transactions et objectifs d’exemple de votre compte ? Vos données personnelles seront conservées.")) return;
  const userId = activeUser.uid;
  const examples = [
    ...transactions.filter((item) => item.isExample).map((item) => ({ collection: "transactions", id: item.id })),
    ...goals.filter((item) => item.isExample).map((item) => ({ collection: "goals", id: item.id }))
  ];
  try {
    for (let start = 0; start < examples.length; start += 400) {
      if (!activeUser || activeUser.uid !== userId) throw new Error("Suppression interrompue : le compte a changé.");
      const batch = sdk.writeBatch(db);
      examples.slice(start, start + 400).forEach((item) => {
        batch.delete(sdk.doc(db, "users", userId, item.collection, item.id));
      });
      await batch.commit();
    }
    const legacyCount = clearLegacyExamples();
    const total = examples.length + legacyCount;
    setAppMessage(total ? `${total} donnée(s) d’exemple supprimée(s). Vos données personnelles sont conservées.` : "Aucune donnée d’exemple à supprimer.");
  } catch (error) {
    console.error("Impossible de supprimer les exemples.", error);
    setAppMessage("Suppression impossible. Vérifiez votre connexion et les règles Firestore.", true);
  }
}

function exportJson() {
  const content = {
    format: "monbudget-export",
    version: 1,
    exportedAt: new Date().toISOString(),
    transactions: transactions.map(({ id, title, amount, type, category, date, isExample }) => ({ id, title, amount, type, category, date, isExample: Boolean(isExample) })),
    goals: goals.map(({ id, name, target, saved, icon, isExample }) => ({ id, name, target, saved, icon: icon || "◎", isExample: Boolean(isExample) }))
  };
  const blob = new Blob([JSON.stringify(content, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `mon-budget-${localDateString(today)}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  setAppMessage("Export JSON téléchargé.");
}

function validateImport(data) {
  if (!data || data.format !== "monbudget-export" || data.version !== 1 || !Array.isArray(data.transactions) || !Array.isArray(data.goals)) {
    throw new Error("Le fichier n’est pas un export Mon Budget valide.");
  }
  if (data.transactions.length + data.goals.length > 2000) throw new Error("L’import ne peut pas dépasser 2 000 éléments.");
  const validId = (id) => typeof id === "string" && id.length > 0 && id.length <= 128 && !id.includes("/");
  const importedTransactions = data.transactions.map((item) => {
    if (!item || !validId(item.id) || typeof item.title !== "string" || !item.title.trim() || item.title.length > 60 ||
      !Number.isFinite(item.amount) || item.amount <= 0 || !["income", "expense"].includes(item.type) ||
      !categories.some((category) => category.name === item.category && category.type === item.type) || !isValidDate(item.date) ||
      (item.isExample !== undefined && typeof item.isExample !== "boolean")) {
      throw new Error("Une transaction du fichier contient des données invalides.");
    }
    return { collection: "transactions", id: item.id, value: { title: item.title.trim(), amount: item.amount, type: item.type, category: item.category, date: item.date, isExample: Boolean(item.isExample) } };
  });
  const importedGoals = data.goals.map((item) => {
    if (!item || !validId(item.id) || typeof item.name !== "string" || !item.name.trim() || item.name.length > 60 ||
      !Number.isFinite(item.target) || item.target <= 0 || !Number.isFinite(item.saved) || item.saved < 0 || item.saved > item.target ||
      (item.icon !== undefined && (typeof item.icon !== "string" || item.icon.length > 8)) ||
      (item.isExample !== undefined && typeof item.isExample !== "boolean")) {
      throw new Error("Un objectif du fichier contient des données invalides.");
    }
    return { collection: "goals", id: item.id, value: { name: item.name.trim(), target: item.target, saved: item.saved, icon: item.icon || "◎", isExample: Boolean(item.isExample) } };
  });
  return [...importedTransactions, ...importedGoals];
}

async function importJson(file) {
  if (!activeUser || !file) return;
  const userId = activeUser.uid;
  try {
    const parsed = JSON.parse(await file.text());
    const items = validateImport(parsed);
    if (!window.confirm(`Importer ${parsed.transactions.length} transaction(s) et ${parsed.goals.length} objectif(s) ? Les éléments portant le même identifiant seront remplacés.`)) return;
    for (let start = 0; start < items.length; start += 400) {
      if (!activeUser || activeUser.uid !== userId) throw new Error("Import interrompu : le compte a changé.");
      const batch = sdk.writeBatch(db);
      items.slice(start, start + 400).forEach((item) => {
        batch.set(sdk.doc(db, "users", userId, item.collection, item.id), item.value);
      });
      await batch.commit();
    }
    setAppMessage(`${items.length} élément(s) importé(s) et synchronisé(s).`);
  } catch (error) {
    console.error("Échec de l’import JSON.", error);
    setAppMessage(error.message || "Import impossible. Vérifiez le fichier et les règles Firestore.", true);
  } finally {
    importFile.value = "";
  }
}

authForm.addEventListener("submit", handleAuthSubmit);
authModeToggle.addEventListener("click", () => {
  creatingAccount = !creatingAccount;
  updateAuthMode();
  setAuthMessage("");
});
passwordReset.addEventListener("click", handlePasswordReset);
document.querySelector("#sign-out-button").addEventListener("click", async () => {
  if (!auth || !sdk) return;
  try {
    await sdk.signOut(auth);
  } catch (error) {
    console.error("Échec de la déconnexion.", error);
    setAppMessage("La déconnexion a échoué. Réessayez.", true);
  }
});
document.querySelector("#transaction-type").addEventListener("change", showCategoryOptions);
transactionForm.addEventListener("submit", handleTransactionSubmit);
goalForm.addEventListener("submit", handleGoalSubmit);
document.querySelector("#goals-list").addEventListener("submit", handleGoalListSubmit);
document.querySelector("#goals-list").addEventListener("click", handleGoalListClick);
document.querySelector("#transaction-list").addEventListener("click", handleTransactionListClick);
document.querySelector("#clear-examples-button").addEventListener("click", clearExampleData);
document.querySelector("#export-button").addEventListener("click", exportJson);
document.querySelector("#import-button").addEventListener("click", () => importFile.click());
importFile.addEventListener("change", () => importJson(importFile.files[0]));
monthFilter.addEventListener("change", render);
categoryFilter.addEventListener("change", renderTransactions);
document.querySelector("#scroll-to-form").addEventListener("click", () => {
  document.querySelector("#transaction-title").focus({ preventScroll: true });
  document.querySelector("#transaction-form-section").scrollIntoView({ behavior: "smooth", block: "center" });
});
document.querySelector("#today-label").textContent = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" }).format(today).toLocaleUpperCase("fr-FR");
setupCategories();
refreshMonthOptions();
render();
initializeFirebase();
