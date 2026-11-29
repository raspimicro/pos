
const app = document.getElementById("app");

const loginAccounts = [
  { username: "cash1", name: "Cash 1", role: "cashier" },
  { username: "cash2", name: "Cash 2", role: "cashier" },
  { username: "admin", name: "Admin", role: "admin" }
];

let currentUser = null;
let selectedUser = null;
let pin = "";
let cart = [];
let products = [];

const euro = value =>
  new Intl.NumberFormat("de-DE", {
    style: "currency",
    currency: "EUR"
  }).format(value);


// --------------------------------------------------
// LOGIN
// --------------------------------------------------

function renderLogin() {
  currentUser = null;
  selectedUser = null;
  pin = "";

  app.innerHTML = `
    <section class="login-page">
      <div class="login-card">
        <div class="brand-icon">🎄</div>
        <h1>Christmas POS</h1>
        <p class="subtitle">Welcome to the Christmas Market</p>

        <h2>Select your account</h2>

        <div class="user-buttons">
          ${loginAccounts.map(user => `
            <button class="user-button"
              data-user="${user.name}">
              <span>${user.role === "admin" ? "🛡️" : "👤"}</span>
              ${user.name}
            </button>
          `).join("")}
        </div>

        <div id="pin-section" class="pin-section hidden">
          <h2 id="pin-title">Enter PIN</h2>

          <div class="pin-display" id="pin-display">
            Enter your PIN
          </div>

          <div class="keypad">
            ${[1,2,3,4,5,6,7,8,9].map(number => `
              <button class="key" data-key="${number}">
                ${number}
              </button>
            `).join("")}

            <button class="key secondary" data-key="clear">C</button>
            <button class="key" data-key="0">0</button>
            <button class="key secondary" data-key="delete">⌫</button>
          </div>

          <button class="primary-button" id="login-button">
            Login
          </button>

          <p id="login-error" class="error-message"></p>
        </div>

        <p class="login-footer">Christmas POS · Version 0.1.0</p>
      </div>
    </section>
  `;

  document.querySelectorAll(".user-button").forEach(button => {
    button.addEventListener("click", () => {
      selectedUser = loginAccounts.find(
        user => user.name === button.dataset.user
      );

      pin = "";

      document.querySelectorAll(".user-button").forEach(item =>
        item.classList.remove("selected")
      );

      button.classList.add("selected");

      document.getElementById("pin-section")
        .classList.remove("hidden");

      document.getElementById("pin-title").textContent =
        `PIN for ${selectedUser.name}`;

      document.getElementById("login-error").textContent = "";

      updatePinDisplay();
    });
  });

  document.querySelectorAll(".key").forEach(button => {
    button.addEventListener("click", () => {
      const key = button.dataset.key;

      if (key === "clear") {
        pin = "";
      } else if (key === "delete") {
        pin = pin.slice(0, -1);
      } else if (pin.length < 4) {
        pin += key;
      }

      updatePinDisplay();
    });
  });

  document.getElementById("login-button")
    .addEventListener("click", login);
}


function updatePinDisplay() {
  const display = document.getElementById("pin-display");

  if (display) {
    display.textContent = pin
      ? "● ".repeat(pin.length)
      : "Enter your PIN";
  }
}


async function login() {
  if (!selectedUser || pin.length !== 4) return;

  const loginButton = document.getElementById("login-button");
  const errorElement = document.getElementById("login-error");

  loginButton.disabled = true;
  errorElement.textContent = "Checking PIN...";

  try {
    const response = await fetch("/api/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      credentials: "same-origin",
      body: JSON.stringify({
        username: selectedUser.username,
        pin
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Login failed.");
    }

    currentUser = {
      id: data.user.id,
      username: data.user.username,
      name: data.user.displayName,
      role: data.user.role
    };

    pin = "";
    cart = [];

    if (currentUser.role === "admin") {
      renderAdmin();
    } else {
      renderPOS();
    }

  } catch (error) {
    errorElement.textContent = error.message;
    pin = "";
    updatePinDisplay();

  } finally {
    const button = document.getElementById("login-button");

    if (button) {
      button.disabled = false;
    }
  }
}


// --------------------------------------------------
// SESSION RESTORATION AND LOGOUT
// --------------------------------------------------

async function restoreSession() {
  try {
    const response = await fetch("/api/me", {
      credentials: "same-origin"
    });

    if (!response.ok) {
      renderLogin();
      return;
    }

    const data = await response.json();

    if (!data.authenticated || !data.user) {
      renderLogin();
      return;
    }

    currentUser = {
      id: data.user.id,
      username: data.user.username,
      name: data.user.displayName,
      role: data.user.role
    };

    cart = [];

    if (currentUser.role === "admin") {
      renderAdmin();
    } else {
      renderPOS();
    }

  } catch (error) {
    console.error("Session check failed:", error);
    renderLogin();
  }
}


async function logout() {
  try {
    await fetch("/api/logout", {
      method: "POST",
      credentials: "same-origin"
    });

  } catch (error) {
    console.error("Logout request failed:", error);
  }

  currentUser = null;
  selectedUser = null;
  pin = "";
  cart = [];
  products = [];

  renderLogin();
}


// --------------------------------------------------
// PRODUCT LOADING FROM D1
// --------------------------------------------------

async function loadProducts() {
  const response = await fetch("/api/products", {
    credentials: "same-origin"
  });

  if (!response.ok) {
    throw new Error("Could not load products.");
  }

  const data = await response.json();

  return data.products.map(product => ({
    ...product,
    price: product.priceCents / 100,
    emoji: "🛍️"
  }));
}


// --------------------------------------------------
// CASHIER POS
// --------------------------------------------------

async function renderPOS() {
  app.innerHTML = `
    <header class="topbar">
      <div class="topbar-brand">🎄 Christmas POS</div>

      <div class="topbar-right">
        <span>${currentUser.name}</span>
        <button class="logout-button" id="logout">Logout</button>
      </div>
    </header>

    <main class="pos-layout">
      <section class="products-section">
        <div class="section-heading">
          <div>
            <h1>Products</h1>
            <p>Select products to add them to the order.</p>
          </div>
        </div>

        <div id="product-grid" class="product-grid">
          <p>Loading products...</p>
        </div>
      </section>

      <aside class="cart-section">
        <div class="cart-heading">
          <h2>Current order</h2>
          <span id="cart-count" class="cart-count">0</span>
        </div>

        <div id="cart-items" class="cart-items">
          <p class="empty-cart">No products selected yet.</p>
        </div>

        <div class="cart-bottom">
          <div class="total-row">
            <span>Total</span>
            <strong id="cart-total">0,00 €</strong>
          </div>

          <button class="primary-button checkout-button"
            id="checkout" disabled>
            Complete order
          </button>

          <button class="cancel-button" id="cancel-order">
            Clear current order
          </button>
        </div>
      </aside>
    </main>
  `;

  document.getElementById("logout")
    .addEventListener("click", logout);

  document.getElementById("checkout")
    .addEventListener("click", checkout);

  document.getElementById("cancel-order").addEventListener("click", () => {
    if (cart.length === 0) return;

    if (confirm("Clear the current, unfinished order?")) {
      cart = [];
      updateCart();
    }
  });

  try {
    const loadedProducts = await loadProducts();

    // Avoid rendering products after the user has left the POS screen.
    if (!document.getElementById("product-grid")) return;

    products = loadedProducts;

    const grid = document.getElementById("product-grid");

    if (products.length === 0) {
      grid.innerHTML = "<p>No products available.</p>";
      return;
    }

    grid.innerHTML = products.map(product => `
      <button class="product-card" data-product="${product.id}">
        <span class="product-emoji">${product.emoji}</span>
        <strong>${product.name}</strong>
        <span class="product-price">${euro(product.price)}</span>
      </button>
    `).join("");

    grid.querySelectorAll(".product-card").forEach(button => {
      button.addEventListener("click", () => {
        addProduct(Number(button.dataset.product));
      });
    });

  } catch (error) {
    console.error("Product loading failed:", error);

    const grid = document.getElementById("product-grid");

    if (grid) {
      grid.innerHTML =
        '<p class="error-message">Could not load products. Please reload the page.</p>';
    }
  }

  updateCart();
}


// --------------------------------------------------
// SHOPPING CART
// --------------------------------------------------

function addProduct(id) {
  const product = products.find(item => item.id === id);
  const existing = cart.find(item => item.id === id);

  if (!product) return;

  if (existing) {
    existing.quantity++;
  } else {
    cart.push({
      ...product,
      quantity: 1
    });
  }

  updateCart();
}


function updateCart() {
  const container = document.getElementById("cart-items");

  if (!container) return;

  const count = cart.reduce(
    (sum, item) => sum + item.quantity,
    0
  );

  const total = cart.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0
  );

  document.getElementById("cart-count").textContent = count;
  document.getElementById("cart-total").textContent = euro(total);
  document.getElementById("checkout").disabled = cart.length === 0;

  if (cart.length === 0) {
    container.innerHTML =
      '<p class="empty-cart">No products selected yet.</p>';
    return;
  }

  container.innerHTML = cart.map(item => `
    <div class="cart-item">
      <div class="cart-item-info">
        <strong>${item.emoji} ${item.name}</strong>
        <span>${euro(item.price)} each</span>
      </div>

      <div class="quantity-controls">
        <button data-action="minus" data-id="${item.id}">−</button>
        <strong>${item.quantity}</strong>
        <button data-action="plus" data-id="${item.id}">+</button>
      </div>

      <strong>${euro(item.price * item.quantity)}</strong>
    </div>
  `).join("");

  container.querySelectorAll("[data-action]").forEach(button => {
    button.addEventListener("click", () => {
      const item = cart.find(
        product => product.id === Number(button.dataset.id)
      );

      if (!item) return;

      if (button.dataset.action === "plus") {
        item.quantity++;

      } else {
        item.quantity--;

        if (item.quantity <= 0) {
          cart = cart.filter(product => product.id !== item.id);
        }
      }

      updateCart();
    });
  });
}


// --------------------------------------------------
// CHECKOUT - TEMPORARY DEMO VERSION
// --------------------------------------------------

function checkout() {
  if (cart.length === 0) return;

  const total = cart.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0
  );

  const receipt = `
CHRISTMAS MARKET
----------------------------
${cart.map(item =>
  `${item.quantity} x ${item.name}\n${euro(item.price * item.quantity)}`
).join("\n")}
----------------------------
TOTAL: ${euro(total)}

Enjoy!!

Thank you for your visit!
`;

  alert(
    "DEMO ORDER\n" +
    "Total: " + euro(total) +
    "\n\nThis is still a prototype. Database storage and printing are not implemented yet."
  );

  console.log(receipt);

  cart = [];
  updateCart();
}


// --------------------------------------------------
// ADMINISTRATION
// --------------------------------------------------

function renderAdmin() {
  app.innerHTML = `
    <header class="topbar">
      <div class="topbar-brand">🎄 Christmas POS</div>

      <div class="topbar-right">
        <span>🛡️ Administrator</span>
        <button class="logout-button" id="logout">Logout</button>
      </div>
    </header>

    <main class="admin-page">
      <h1>Administration</h1>
      <p>Welcome, ${currentUser.name}.</p>

      <div class="admin-grid">

        <div class="admin-card">
          <span>🛍️</span>
          <h2>Products & prices</h2>
          <p>Manage products and their prices.</p>
          <span class="coming-soon">Coming next</span>
        </div>

        <div class="admin-card">
          <span>👥</span>
          <h2>User accounts</h2>
          <p>Manage Cash 1, Cash 2 and Admin.</p>
          <span class="coming-soon">Coming next</span>
        </div>

        <div class="admin-card">
          <span>🖨️</span>
          <h2>Printer settings</h2>
          <p>Configure and test receipt printing.</p>
          <span class="coming-soon">Coming next</span>
        </div>

        <div class="admin-card">
          <span>🧾</span>
          <h2>Receipt design</h2>
          <p>Customize your receipt messages.</p>
          <span class="coming-soon">Coming next</span>
        </div>

        <div class="admin-card">
          <span>📊</span>
          <h2>Sales statistics</h2>
          <p>Review revenue and product sales.</p>
          <span class="coming-soon">Coming next</span>
        </div>

        <div class="admin-card">
          <span>📋</span>
          <h2>Order history</h2>
          <p>Review completed and cancelled orders.</p>
          <span class="coming-soon">Coming next</span>
        </div>

      </div>
    </main>
  `;

  document.getElementById("logout")
    .addEventListener("click", logout);
}


// --------------------------------------------------
// APPLICATION START
// --------------------------------------------------

restoreSession();
