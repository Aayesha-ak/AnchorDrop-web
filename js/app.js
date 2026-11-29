/**
 * AnchorDrop — Core Frontend Application Logic
 * Pure Vanilla JavaScript (Beginner-friendly & readable for viva/class presentations)
 * Communicates with the Node.js + Express + SQLite backend using fetch().
 * Keeps Compatibility Engine and current UI session helper.
 */

// ============================================================================
// 1. HELPER FUNCTIONS (HTML ESCAPING & API REQUESTS WITH fetch())
// ============================================================================
function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function apiRequest(url, method = "GET", bodyData = null) {
  const options = {
    method: method,
    headers: {
      "Content-Type": "application/json"
    }
  };

  if (bodyData !== null) {
    options.body = JSON.stringify(bodyData);
  }

  let response;
  try {
    response = await fetch(url, options);
  } catch (networkErr) {
    throw new Error("Could not connect to the AnchorDrop server. Please make sure the server is running.");
  }

  let data = {};
  try {
    data = await response.json();
  } catch (parseErr) {
    data = {};
  }

  if (!response.ok) {
    throw new Error(data.error || `Server error (${response.status}). Please try again.`);
  }

  return data;
}

// ============================================================================
// 2. DATABASE API WRAPPER (CONNECTED TO EXPRESS + SQLITE)
// ============================================================================
const AnchorDropDB = {
  // Remove old LocalStorage demo keys if they exist from the earlier version
  clearLegacyStorage() {
    localStorage.removeItem("anchordrop_docks");
    localStorage.removeItem("anchordrop_vessels");
    localStorage.removeItem("anchordrop_bookings");
  },

  async resetDemo() {
    try {
      await apiRequest("/api/demo/reset", "POST");

      // Refresh current user session if using a demo account
      const currentUser = Auth.getUser();
      if (currentUser && currentUser.email === "sarah@boater.com") {
        await Auth.loginDemoBoater(false);
      } else if (currentUser && currentUser.email === "robert@marina.com") {
        await Auth.loginDemoOwner(false);
      } else {
        localStorage.removeItem("anchordrop_user");
      }

      alert("Demo data has been reset to default values in SQLite!");
      window.location.reload();
    } catch (err) {
      alert("Error resetting demo data: " + err.message);
    }
  },

  // --------------------------------------------------------------------------
  // Docks CRUD
  // --------------------------------------------------------------------------
  async getDocks(ownerId = null) {
    let url = "/api/docks";
    if (ownerId) {
      url = `/api/docks?ownerId=${encodeURIComponent(ownerId)}`;
    }
    return await apiRequest(url, "GET");
  },

  async getDockById(id) {
    return await apiRequest(`/api/docks/${encodeURIComponent(id)}`, "GET");
  },

  async saveDock(dock) {
    if (dock.id) {
      return await apiRequest(`/api/docks/${encodeURIComponent(dock.id)}`, "PUT", dock);
    } else {
      return await apiRequest("/api/docks", "POST", dock);
    }
  },

  async deleteDock(id) {
    return await apiRequest(`/api/docks/${encodeURIComponent(id)}`, "DELETE");
  },

  // --------------------------------------------------------------------------
  // Vessels CRUD
  // --------------------------------------------------------------------------
  async getVessels(ownerId = null) {
    let url = "/api/vessels";
    if (ownerId) {
      url = `/api/vessels?ownerId=${encodeURIComponent(ownerId)}`;
    }
    return await apiRequest(url, "GET");
  },

  async saveVessel(vessel) {
    if (vessel.id) {
      return await apiRequest(`/api/vessels/${encodeURIComponent(vessel.id)}`, "PUT", vessel);
    } else {
      return await apiRequest("/api/vessels", "POST", vessel);
    }
  },

  async deleteVessel(id) {
    return await apiRequest(`/api/vessels/${encodeURIComponent(id)}`, "DELETE");
  },

  // --------------------------------------------------------------------------
  // Bookings CRUD
  // --------------------------------------------------------------------------
  async getBookings(filter = {}) {
    let url = "/api/bookings";
    if (filter.boaterId) {
      url = `/api/bookings?boaterId=${encodeURIComponent(filter.boaterId)}`;
    } else if (filter.ownerId) {
      url = `/api/bookings?ownerId=${encodeURIComponent(filter.ownerId)}`;
    }
    return await apiRequest(url, "GET");
  },

  async createBooking(booking) {
    return await apiRequest("/api/bookings", "POST", booking);
  },

  async updateBookingStatus(id, newStatus) {
    try {
      await apiRequest(`/api/bookings/${encodeURIComponent(id)}/status`, "PUT", {
        status: newStatus
      });
      return true;
    } catch (err) {
      alert(err.message);
      return false;
    }
  },

  async reportDelay(bookingId, newEta, note) {
    try {
      await apiRequest(`/api/bookings/${encodeURIComponent(bookingId)}/delay`, "PUT", {
        newEta: newEta,
        note: note
      });
      return true;
    } catch (err) {
      alert(err.message);
      return false;
    }
  },

  async deleteBooking(id, boaterId) {
    return await apiRequest(
      `/api/bookings/${encodeURIComponent(id)}?boaterId=${encodeURIComponent(boaterId)}`,
      "DELETE"
    );
  }
};

// ============================================================================
// 3. COMPATIBILITY ENGINE
// ============================================================================
/**
 * Calculates vessel-to-dock suitability based on dimensions:
 * 1. Vessel Length <= Dock Max Length
 * 2. Vessel Beam (Width) <= Dock Max Beam
 * 3. Vessel Draft (Depth below water) <= Dock Minimum Water Depth
 */
function checkCompatibility(vessel, dock) {
  const errors = [];

  if (Number(vessel.length) > Number(dock.maxLength)) {
    errors.push(`Vessel Length (${vessel.length} ft) exceeds berth capacity of ${dock.maxLength} ft.`);
  }

  if (Number(vessel.beam) > Number(dock.maxBeam)) {
    errors.push(`Vessel Beam (${vessel.beam} ft wide) exceeds berth width of ${dock.maxBeam} ft.`);
  }

  if (Number(vessel.draft) > Number(dock.minDepth)) {
    errors.push(`Vessel Draft (${vessel.draft} ft underwater) exceeds dock minimum depth (${dock.minDepth} ft). High risk of vessel grounding!`);
  }

  return {
    compatible: errors.length === 0,
    errors: errors
  };
}

// ============================================================================
// 4. AUTHENTICATION & SESSION MANAGEMENT
// ============================================================================
const Auth = {
  // Stores only the currently signed-in user's non-sensitive session info (id, name, email, role)
  getUser() {
    const userStr = localStorage.getItem("anchordrop_user");
    if (!userStr) return null;

    try {
      const parsed = JSON.parse(userStr);
      // Ensure old pre-database session objects without a database id are cleared
      if (!parsed || !parsed.id) {
        localStorage.removeItem("anchordrop_user");
        return null;
      }
      return parsed;
    } catch (err) {
      localStorage.removeItem("anchordrop_user");
      return null;
    }
  },

  login(user) {
    localStorage.setItem("anchordrop_user", JSON.stringify(user));
  },

  logout() {
    localStorage.removeItem("anchordrop_user");
    window.location.href = "login.html";
  },

  async loginWithCredentials(email, password, role) {
    const data = await apiRequest("/api/auth/login", "POST", {
      email: email,
      password: password,
      role: role
    });
    this.login(data.user);
    return data.user;
  },

  async registerAccount(name, email, password, role) {
    const data = await apiRequest("/api/auth/register", "POST", {
      name: name,
      email: email,
      password: password,
      role: role
    });
    this.login(data.user);
    return data.user;
  },

  async loginDemoBoater(shouldRedirect = true) {
    const data = await apiRequest("/api/auth/demo", "POST", { role: "boater" });
    this.login(data.user);
    if (shouldRedirect) {
      window.location.href = "boater-dashboard.html";
    }
    return data.user;
  },

  async loginDemoOwner(shouldRedirect = true) {
    const data = await apiRequest("/api/auth/demo", "POST", { role: "owner" });
    this.login(data.user);
    if (shouldRedirect) {
      window.location.href = "owner-dashboard.html";
    }
    return data.user;
  }
};

// ============================================================================
// 5. NAVBAR SYNC (AUTOMATIC LOGIN BADGE & LINKS)
// ============================================================================
function renderNavbar() {
  const user = Auth.getUser();
  const navContainer = document.querySelector(".nav-links");
  if (!navContainer) return;

  const currentPath = window.location.pathname.split("/").pop() || "index.html";

  let html = `
    <a href="index.html" class="${currentPath === 'index.html' ? 'active' : ''}">Home</a>
    <a href="explore.html" class="${currentPath === 'explore.html' ? 'active' : ''}">Explore Docks</a>
    <a href="how-it-works.html" class="${currentPath === 'how-it-works.html' ? 'active' : ''}">How It Works</a>
  `;

  if (user) {
    if (user.role === "boater") {
      html += `<a href="boater-dashboard.html" class="${currentPath === 'boater-dashboard.html' ? 'active' : ''}">Boater Dashboard</a>`;
    } else {
      html += `<a href="owner-dashboard.html" class="${currentPath === 'owner-dashboard.html' ? 'active' : ''}">Owner Dashboard</a>`;
    }
    html += `
      <span class="nav-user-badge">${escapeHtml(user.name.split(' ')[0])} (${escapeHtml(user.role)})</span>
      <a href="javascript:void(0)" onclick="Auth.logout()" style="color:#F87171;">Sign Out</a>
    `;
  } else {
    html += `<a href="login.html" class="${currentPath === 'login.html' ? 'active' : ''}">Sign In</a>`;
  }

  navContainer.innerHTML = html;
}

// Auto-run on load
document.addEventListener("DOMContentLoaded", () => {
  AnchorDropDB.clearLegacyStorage();
  renderNavbar();
});

// Expose globally for console inspection & debugging
if (typeof window !== "undefined") {
  window.AnchorDropDB = AnchorDropDB;
  window.checkCompatibility = checkCompatibility;
  window.Auth = Auth;
  window.escapeHtml = escapeHtml;
}
