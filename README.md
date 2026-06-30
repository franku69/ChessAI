

https://github.com/user-attachments/assets/87d4b497-210a-4163-ac3d-24d893d77be9

# CHESSAI

A web-based chess game with a Node.js server and an R-based chess engine.

## Important Note

Do **not** open `index.html` directly by double-clicking it.

This app needs the backend server to run first. After starting the server, open the app in your browser using:

```text
http://localhost:8080
```

---

# How to Open the App After Downloading from GitHub

## 1. Download the Project

Download the repository from GitHub, then extract the ZIP file.

Example folder location:

```text
C:\Users\YourName\Desktop\CHESSAI-main
```

---

## 2. Install Node.js

Download and install Node.js from the official website:

```text
https://nodejs.org
```

After installing, open PowerShell and check if Node.js is working:

```powershell
node -v
npm -v
```

If both commands show version numbers, Node.js is installed correctly.

---

## 3. Install R

Download and install R from:

```text
https://cran.r-project.org
```

This project uses R to run the chess engine file:

```text
chess.R
```

After installing R, make sure `Rscript.exe` exists in a folder similar to this:

```text
C:\Program Files\R\R-4.5.2\bin\x64\Rscript.exe
```

If your R version is different, update the R path inside `server.js`.

Example:

```js
const RSCRIPT = process.platform === 'win32'
    ? 'C:\\Program Files\\R\\R-4.5.2\\bin\\x64\\Rscript.exe'
    : 'Rscript';
```

Change `R-4.5.2` to your installed R version if needed.

---

## 4. Install pnpm

Open PowerShell and run:

```powershell
npm install -g pnpm
```

Check if pnpm is installed:

```powershell
pnpm -v
```

---

## 5. Open the Project Folder in PowerShell

Go to the project folder.

Example:

```powershell
cd C:\Users\YourName\Desktop\CHESSAI-main
```

---

## 6. Install Project Dependencies

Run:

```powershell
pnpm install
```

If the project says `Cannot find module 'chess.js'`, run:

```powershell
pnpm add chess.js@0.10.3
```

---

## 7. Install Required R Package

Open R or RStudio, then run:

```r
install.packages("jsonlite")
```

This package is needed so the R chess engine can return data to the Node.js server.

---

## 8. Start the App

In PowerShell, inside the project folder, run:

```powershell
pnpm start
```

If it works, you should see:

```text
Resilient server active on port 8080
```

---

## 9. Open the Game

Open your browser and go to:

```text
http://localhost:8080
```

If the game does not update properly, press:

```text
CTRL + F5
```

Then click **Reset Match** and start playing.

---

# Localhost Warning

This app runs locally on your computer using:

```text
http://localhost:8080
```

That means other people cannot play it from their own device unless they also run the server on their own computer.

For online or Play Store use, the backend must be deployed online using a hosting service such as:

```text
Google Cloud Run
Render
Railway
Fly.io
DigitalOcean
AWS
```

After deployment, update the frontend API URL in:

```text
public/index.html
```

For local testing:

```js
const API_BASE = "";
```

For online deployment:

```js
const API_BASE = "https://your-online-server-url.com";
```

---

# Common Errors and Fixes

## Error: `pnpm is not recognized`

Install pnpm:

```powershell
npm install -g pnpm
```

Then restart PowerShell.

---

## Error: `node is not recognized`

Install Node.js from:

```text
https://nodejs.org
```

Then restart PowerShell.

---

## Error: `Cannot find module 'chess.js'`

Run:

```powershell
pnpm add chess.js@0.10.3
```

Then start the server again:

```powershell
pnpm start
```

---

## Error: Rscript path not found

Check your installed R version in:

```text
C:\Program Files\R\
```

Then update this line in `server.js`:

```js
const RSCRIPT = process.platform === 'win32'
    ? 'C:\\Program Files\\R\\R-4.5.2\\bin\\x64\\Rscript.exe'
    : 'Rscript';
```

Example: if your installed version is `R-4.4.3`, change it to:

```js
const RSCRIPT = process.platform === 'win32'
    ? 'C:\\Program Files\\R\\R-4.4.3\\bin\\x64\\Rscript.exe'
    : 'Rscript';
```

---

## Browser shows network error

Make sure the server is running first:

```powershell
pnpm start
```

Then open:

```text
http://localhost:8080
```

Also make sure `public/index.html` has this for local testing:

```js
const API_BASE = "";
```

---

# How to Stop the Server

In PowerShell, press:

```text
CTRL + C
```

If it asks:

```text
Terminate batch job (Y/N)?
```

Type:

```text
Y
```

Then press Enter.

---

# Project Structure

```text
CHESSAI-main
│
├── public
│   └── index.html
│
├── chess.R
├── server.js
├── package.json
├── pnpm-lock.yaml
└── README.md
```

---

# Summary

To run the app:

```powershell
cd C:\Users\YourName\Desktop\CHESSAI-main
pnpm install
pnpm start
```

Then open:

```text
http://localhost:8080
```

## Open Source Notice

This project uses Stockfish, an open-source chess engine licensed under the GNU General Public License version 3 (GPLv3).

Stockfish is used as the local chess AI engine. This project is not affiliated with or endorsed by the official Stockfish project.

Stockfish source code: https://github.com/official-stockfish/Stockfish

GPLv3 license text is included in `LICENSES/GPL-3.0.txt`.

