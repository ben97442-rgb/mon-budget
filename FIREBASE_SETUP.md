# Configuration Firebase

1. Dans la console Firebase, créez un projet et ajoutez une application Web.
2. Dans **Authentication > Sign-in method**, activez **E-mail/Mot de passe**.
3. Créez la base de données Firestore.
4. Copiez la configuration Web dans `firebase-config.js` en remplaçant les valeurs `REMPLACER_PAR_...`.
5. Publiez le contenu de `firestore.rules` dans **Firestore Database > Règles**. Ne laissez pas la base en mode test : les règles limitent la lecture et l’écriture à `users/{uid}/...` pour le compte authentifié correspondant.
6. Hébergez l’application en HTTPS (ou servez-la sur `localhost` pendant le développement). Ajoutez le domaine de production à **Authentication > Settings > Authorized domains**. Ne l’ouvrez pas directement avec une URL `file://`.

Les nouveaux comptes reçoivent des données de démonstration privées, supprimables avec **Effacer les exemples**. L’import JSON fusionne les éléments par identifiant et remplace ceux qui portent le même identifiant. Les exports sont des fichiers non chiffrés : conservez-les dans un emplacement sûr.

La configuration Firebase Web est visible dans le navigateur et n’est pas un secret. La confidentialité repose sur les règles Firestore publiées, l’authentification et l’utilisation d’HTTPS.
