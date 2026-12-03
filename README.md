# Trot : pilotage Bluetooth de la trottinette

Appli Android (Capacitor) qui remplace l'appli Vicont : état en direct, verrouillage,
mode de démarrage, régulateur, bip, protégée par un code d'accès.

## Installer l'APK
Chaque push compile l'APK dans GitHub Actions (workflow « APK Android »).
Le fichier `Trot.apk` se trouve dans **Releases** (dernière version) et dans les artefacts du build.

## Code d'accès
- Demandé à la première ouverture (4 à 6 chiffres), puis à chaque retour dans l'appli
  après le délai choisi dans les réglages.
- Stocké sous forme d'empreinte PBKDF2-SHA256 salée. Après 5 erreurs, attente de 30 s qui double à chaque erreur.
- Limite : la trottinette n'a pas de mot de passe Bluetooth. Le code protège l'appli. « Garer et verrouiller »
  laisse la trottinette en mode sécurité.

## Développer
```
npm install
npm run build                    # génère www/app.js et les polices
python3 -m http.server -d www    # puis http://localhost:8000/?demo (trottinette simulée)
```

## Protocole
Voir `src/protocol.js`. Trame `FA AF A5 5A | code | longueur | données | somme`.
Démarrage : `1` = direct, `2` = au pied (inversé par rapport à la première version).

---

# Scan PDF : scanner des documents en PDF

Appli Android native (Kotlin) dans `scanner/`.

- **Scanner** : scanner de documents Google (ML Kit). Détection et recadrage automatiques des bords,
  filtres (couleur, noir et blanc), plusieurs pages, import depuis la galerie possible. Résultat : un PDF.
- **Photos → PDF** : choisir des photos de la galerie, une photo par page A4 (fonctionne sans les services Google).
- Liste des PDF avec miniature : ouvrir, partager, enregistrer dans un dossier (Téléchargements, Drive…), renommer, supprimer.

L'APK `ScanPDF.apk` est compilé par le workflow « APK Scan PDF » et publié dans **Releases** (`scan-v1.0.N`).
Android 8 minimum. Le scanner nécessite les services Google Play (module téléchargé à la première utilisation).
