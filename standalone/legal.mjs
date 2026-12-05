export const legalPages = {
  "/privacy": {
    title: "Privacy Policy",
    intro: "This policy describes the local desktop edition of Pocket Ledger.",
    content: `
      <section>
        <h2>What Pocket Ledger stores</h2>
        <p>The app stores saved entries and their details, including dates, amounts, descriptions, source filenames, available references, notes, categories, and split or repayment information. It also stores payment method labels, opening balances, and ledger settings in a SQLite database on your computer. Your theme preference is stored in your browser.</p>
      </section>
      <section>
        <h2>How statements are processed</h2>
        <p>The browser reads CSV files and sends the normalized rows you save to the local app. Screenshot extraction sends the image to the Pocket Ledger server on this computer. This feature uses Windows OCR on Windows or a separately configured PaddleOCR environment. Pocket Ledger doesn’t retain a copy of the original CSV or screenshot in the ledger. Installing or warming up PaddleOCR may download model files.</p>
      </section>
      <section>
        <h2>Where your data goes</h2>
        <p>The local server listens on <code>127.0.0.1</code>. The local edition has no bank connection, account sign-in, or built-in analytics telemetry. If you export the ledger, copy it to a synced folder, or share a backup, those copies are handled by the destination you choose. This policy covers the local edition. A hosted deployment can store and process data differently.</p>
      </section>
      <section>
        <h2>Keeping, exporting, and deleting data</h2>
        <p>Your ledger stays in <code>data/pocket-ledger.sqlite</code> by default. The file has no app-level encryption. Use your device’s account and disk protections and keep backups in a protected location.</p>
        <p>Entries moved to Trash remain available until permanently deleted. Reset ledger clears the local app’s ledger and settings. Neither action removes copies you exported or backed up. CSV export contains the visible transactions and is not a full backup.</p>
      </section>`,
  },
  "/terms": {
    title: "Terms of Service",
    intro: "These terms describe use of the local desktop edition of Pocket Ledger.",
    content: `
      <section>
        <h2>What the app does</h2>
        <p>Pocket Ledger helps you record, review, and summarize personal spending and account activity. It is a recordkeeping tool. It does not hold or move money, connect to your bank, or provide financial, investment, tax, or legal advice.</p>
      </section>
      <section>
        <h2>Use statements you’re authorized to handle</h2>
        <p>Only import statements or enter information you have permission to use. When recording shared expenses or repayments, include only the information you need for your own records.</p>
      </section>
      <section>
        <h2>Check figures before relying on them</h2>
        <p>Imports and screenshot recognition can miss rows or read amounts and directions incorrectly. Categories and forecasts are estimates or suggestions where indicated. Check them against your source statements, confirm split amounts, and use your bank’s records to verify balances or payment obligations.</p>
      </section>
      <section>
        <h2>Protect your records</h2>
        <p>Keep your device secure and keep a current backup of your SQLite ledger. Permanent deletion and reset can’t be undone in the app. The app is provided as available, subject to any rights that apply to you under law.</p>
      </section>`,
  },
};
