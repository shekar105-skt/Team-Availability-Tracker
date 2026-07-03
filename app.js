/**
 * Team Availability Tracker v2 — Frontend Application
 * Hash-based SPA with Dashboard, Teams, and Admin views.
 */

(() => {
    "use strict";

    // ── Configuration ──────────────────────────────────────────────────
    const API_BASE = "http://127.0.0.1:5000";

    // ── DOM References ─────────────────────────────────────────────────
    const sidebar         = document.getElementById("sidebar");
    const sidebarOverlay  = document.getElementById("sidebar-overlay");
    const hamburgerBtn    = document.getElementById("hamburger-btn");
    const loadingSpinner  = document.getElementById("loading-spinner");
    const errorBanner     = document.getElementById("error-banner");
    const errorMessageEl  = document.getElementById("error-message");
    const errorDismissBtn = document.getElementById("error-dismiss");
    const toastContainer  = document.getElementById("toast-container");

    // Views
    const views = {
        dashboard: document.getElementById("view-dashboard"),
        teams:     document.getElementById("view-teams"),
        admin:     document.getElementById("view-admin"),
    };

    // Nav links
    const navLinks = {
        dashboard: document.getElementById("nav-dashboard"),
        teams:     document.getElementById("nav-teams"),
        admin:     document.getElementById("nav-admin"),
    };

    // Dashboard
    const dashboardStatsEl     = document.getElementById("dashboard-stats");
    const dashboardBreakdownEl = document.getElementById("dashboard-breakdown");

    // Teams
    const teamsContainerEl = document.getElementById("teams-container");

    // Admin
    const formCreateTeam   = document.getElementById("form-create-team");
    const teamNameInput    = document.getElementById("team-name-input");
    const teamDescInput    = document.getElementById("team-desc-input");
    const formAddMember    = document.getElementById("form-add-member");
    const memberNameInput  = document.getElementById("member-name-input");
    const memberTeamSelect = document.getElementById("member-team-select");
    const adminTeamsList   = document.getElementById("admin-teams-list");
    const adminMembersList = document.getElementById("admin-members-list");

    // Confirm Dialog
    const confirmDialog = document.getElementById("confirm-dialog");
    const confirmTitle  = document.getElementById("confirm-title");
    const confirmBody   = document.getElementById("confirm-body");
    const confirmCancel = document.getElementById("confirm-cancel");
    const confirmOk     = document.getElementById("confirm-ok");

    // ── State ──────────────────────────────────────────────────────────
    let members = [];
    let teams   = [];
    let dashboardData = null;
    let currentView = "dashboard";
    let pendingConfirm = null;

    // ── Utilities ──────────────────────────────────────────────────────

    function getInitials(name) {
        return name.split(" ").map(w => w[0]).join("").toUpperCase().slice(0, 2);
    }

    function escapeHtml(text) {
        const div = document.createElement("div");
        div.textContent = text;
        return div.innerHTML;
    }

    function showToast(message, type = "success") {
        const toast = document.createElement("div");
        toast.className = `toast toast-${type}`;
        toast.textContent = message;
        toastContainer.appendChild(toast);
        setTimeout(() => toast.remove(), 3000);
    }

    function showError(msg) {
        errorMessageEl.textContent = msg;
        errorBanner.classList.remove("hidden");
    }

    function hideError() {
        errorBanner.classList.add("hidden");
    }

    function showLoading() { loadingSpinner.classList.remove("hidden"); }
    function hideLoading() { loadingSpinner.classList.add("hidden"); }

    // ── Confirm Dialog ─────────────────────────────────────────────────

    function showConfirm(title, body) {
        return new Promise((resolve) => {
            confirmTitle.textContent = title;
            confirmBody.textContent = body;
            confirmDialog.classList.remove("hidden");
            pendingConfirm = resolve;
        });
    }

    confirmOk.addEventListener("click", () => {
        confirmDialog.classList.add("hidden");
        if (pendingConfirm) { pendingConfirm(true); pendingConfirm = null; }
    });

    confirmCancel.addEventListener("click", () => {
        confirmDialog.classList.add("hidden");
        if (pendingConfirm) { pendingConfirm(false); pendingConfirm = null; }
    });

    // ── Mobile Sidebar ─────────────────────────────────────────────────

    hamburgerBtn.addEventListener("click", () => {
        sidebar.classList.toggle("open");
        sidebarOverlay.classList.toggle("open");
    });

    sidebarOverlay.addEventListener("click", () => {
        sidebar.classList.remove("open");
        sidebarOverlay.classList.remove("open");
    });

    // Close sidebar on nav click (mobile)
    document.querySelectorAll(".nav-link").forEach(link => {
        link.addEventListener("click", () => {
            sidebar.classList.remove("open");
            sidebarOverlay.classList.remove("open");
        });
    });

    // ── Router ─────────────────────────────────────────────────────────

    function navigateTo(viewName) {
        if (!views[viewName]) viewName = "dashboard";
        currentView = viewName;

        // Toggle view visibility
        Object.entries(views).forEach(([name, el]) => {
            el.classList.toggle("active", name === viewName);
        });

        // Toggle nav active state
        Object.entries(navLinks).forEach(([name, el]) => {
            el.classList.toggle("active", name === viewName);
        });

        // Load data for view
        if (viewName === "dashboard") loadDashboard();
        if (viewName === "teams")     loadTeamsView();
        if (viewName === "admin")     loadAdminView();
    }

    function handleHash() {
        const hash = window.location.hash.replace("#", "") || "dashboard";
        navigateTo(hash);
    }

    window.addEventListener("hashchange", handleHash);

    // ── API Calls ──────────────────────────────────────────────────────

    async function apiFetch(url, options = {}) {
        const res = await fetch(`${API_BASE}${url}`, {
            headers: { "Content-Type": "application/json" },
            ...options,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
        return data;
    }

    async function fetchMembers()      { return apiFetch("/users"); }
    async function fetchTeams()        { return apiFetch("/teams"); }
    async function fetchDashboard()    { return apiFetch("/dashboard/stats"); }

    async function updateAvailability(userId, available) {
        return apiFetch(`/users/${userId}/availability`, {
            method: "PUT",
            body: JSON.stringify({ available }),
        });
    }

    async function createTeam(name, description) {
        return apiFetch("/teams", {
            method: "POST",
            body: JSON.stringify({ name, description }),
        });
    }

    async function deleteTeam(teamId) {
        return apiFetch(`/teams/${teamId}`, { method: "DELETE" });
    }

    async function createMember(name, team_id) {
        return apiFetch("/users", {
            method: "POST",
            body: JSON.stringify({ name, team_id: team_id || null }),
        });
    }

    async function deleteMember(userId) {
        return apiFetch(`/users/${userId}`, { method: "DELETE" });
    }

    // ── Dashboard View ─────────────────────────────────────────────────

    async function loadDashboard() {
        try {
            dashboardData = await fetchDashboard();
            renderDashboard();
        } catch (err) {
            showError("Could not load dashboard. Ensure the backend is running.");
            console.error(err);
        }
    }

    function renderDashboard() {
        if (!dashboardData) return;
        const d = dashboardData;

        dashboardStatsEl.innerHTML = `
            <div class="stat-card">
                <div class="stat-icon icon-total">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
                </div>
                <span class="stat-value">${d.total_members}</span>
                <span class="stat-label">Total Members</span>
            </div>
            <div class="stat-card">
                <div class="stat-icon icon-available">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
                </div>
                <span class="stat-value">${d.available}</span>
                <span class="stat-label">Available</span>
            </div>
            <div class="stat-card">
                <div class="stat-icon icon-unavailable">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
                </div>
                <span class="stat-value">${d.unavailable}</span>
                <span class="stat-label">Unavailable</span>
            </div>
            <div class="stat-card">
                <div class="stat-icon icon-teams">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>
                </div>
                <span class="stat-value">${d.total_teams}</span>
                <span class="stat-label">Teams</span>
            </div>
        `;

        // Team breakdown bars
        if (d.team_breakdown.length === 0) {
            dashboardBreakdownEl.innerHTML = `<p class="admin-list-empty">No teams yet. Create one in the Admin panel.</p>`;
            return;
        }

        dashboardBreakdownEl.innerHTML = d.team_breakdown.map((t, i) => {
            const pct = t.member_count > 0 ? Math.round((t.available_count / t.member_count) * 100) : 0;
            return `
                <div class="breakdown-card" style="animation-delay:${0.05 * (i + 1)}s">
                    <div class="breakdown-header">
                        <span class="breakdown-name">${escapeHtml(t.name)}</span>
                        <span class="breakdown-count">${t.member_count} member${t.member_count !== 1 ? "s" : ""}</span>
                    </div>
                    <div class="breakdown-bar-track">
                        <div class="breakdown-bar-fill" style="width:${pct}%"></div>
                    </div>
                    <div class="breakdown-stats">
                        <span class="breakdown-stat-available">● ${t.available_count} available</span>
                        <span class="breakdown-stat-unavailable">● ${t.unavailable_count} unavailable</span>
                    </div>
                </div>
            `;
        }).join("");
    }

    // ── Teams View ─────────────────────────────────────────────────────

    async function loadTeamsView() {
        try {
            [teams, members] = await Promise.all([fetchTeams(), fetchMembers()]);
            renderTeamsView();
        } catch (err) {
            showError("Could not load teams. Ensure the backend is running.");
            console.error(err);
        }
    }

    function renderTeamsView() {
        const grouped = {};

        // Group by team
        teams.forEach(t => { grouped[t.id] = { ...t, members: [] }; });
        const unassigned = [];

        members.forEach(m => {
            if (m.team_id && grouped[m.team_id]) {
                grouped[m.team_id].members.push(m);
            } else {
                unassigned.push(m);
            }
        });

        let html = "";

        // Render each team group
        Object.values(grouped).forEach((team, i) => {
            const avail = team.members.filter(m => m.available).length;
            const total = team.members.length;
            html += renderTeamGroup(team, team.members, avail, total, i);
        });

        // Unassigned group
        if (unassigned.length > 0) {
            const avail = unassigned.filter(m => m.available).length;
            html += renderTeamGroup(
                { id: "unassigned", name: "Unassigned", description: "Members not assigned to any team" },
                unassigned, avail, unassigned.length, Object.keys(grouped).length
            );
        }

        if (!html) {
            html = `<p class="admin-list-empty">No teams or members found. Use the Admin panel to get started.</p>`;
        }

        teamsContainerEl.innerHTML = html;

        // Attach toggle handlers
        teamsContainerEl.querySelectorAll(".toggle-input").forEach(input => {
            input.addEventListener("change", handleToggle);
        });

        // Attach collapse handlers
        teamsContainerEl.querySelectorAll(".team-group-header").forEach(header => {
            header.addEventListener("click", () => {
                header.closest(".team-group").classList.toggle("collapsed");
            });
        });
    }

    function renderTeamGroup(team, teamMembers, avail, total, index) {
        const membersHtml = teamMembers.length > 0
            ? teamMembers.map(m => renderMemberCard(m)).join("")
            : `<p class="admin-list-empty">No members in this team.</p>`;

        return `
            <div class="team-group" style="animation-delay:${0.05 * (index + 1)}s">
                <div class="team-group-header">
                    <svg class="team-group-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="6 9 12 15 18 9"/>
                    </svg>
                    <div class="team-group-info">
                        <div class="team-group-name">${escapeHtml(team.name)}</div>
                        <div class="team-group-meta">${total} member${total !== 1 ? "s" : ""}</div>
                    </div>
                    <span class="team-group-badge badge-ratio">${avail}/${total} online</span>
                </div>
                <div class="team-group-body">
                    ${membersHtml}
                </div>
            </div>
        `;
    }

    function renderMemberCard(member) {
        const statusText = member.available ? "Available" : "Unavailable";
        const cls = member.available ? "is-available" : "is-unavailable";
        const toggleId = `toggle-${member.id}`;

        return `
            <div class="member-card ${cls}" id="member-card-${member.id}">
                <div class="member-avatar" aria-hidden="true">${getInitials(member.name)}</div>
                <div class="member-info">
                    <div class="member-name">${escapeHtml(member.name)}</div>
                    <span class="member-status">
                        <span class="status-dot"></span>
                        ${statusText}
                    </span>
                </div>
                <div class="toggle-wrapper">
                    <input type="checkbox" class="toggle-input" id="${toggleId}" data-user-id="${member.id}"
                        ${member.available ? "checked" : ""}
                        aria-label="Toggle availability for ${escapeHtml(member.name)}" />
                    <label class="toggle-label" for="${toggleId}"></label>
                </div>
            </div>
        `;
    }

    async function handleToggle(e) {
        const input = e.target;
        const userId = parseInt(input.dataset.userId, 10);
        const newAvailable = input.checked;
        const label = input.nextElementSibling;

        label.classList.add("is-updating");

        try {
            const updated = await updateAvailability(userId, newAvailable);

            // Update local state
            const idx = members.findIndex(m => m.id === updated.id);
            if (idx !== -1) members[idx] = { ...members[idx], ...updated };

            // Re-render the card in place
            const card = document.getElementById(`member-card-${updated.id}`);
            if (card) {
                const temp = document.createElement("div");
                temp.innerHTML = renderMemberCard({ ...members[idx] });
                const newCard = temp.firstElementChild;
                newCard.querySelector(".toggle-input").addEventListener("change", handleToggle);
                card.replaceWith(newCard);
            }

            // Update team group badge
            renderTeamGroupBadges();

            showToast(`${updated.name} is now ${updated.available ? "Available" : "Unavailable"}`, "success");
        } catch (err) {
            input.checked = !newAvailable;
            label.classList.remove("is-updating");
            showToast(err.message || "Failed to update.", "error");
        }
    }

    function renderTeamGroupBadges() {
        // Recalculate badges without full re-render
        teamsContainerEl.querySelectorAll(".team-group").forEach(group => {
            const cards = group.querySelectorAll(".member-card");
            const total = cards.length;
            const avail = group.querySelectorAll(".member-card.is-available").length;
            const badge = group.querySelector(".team-group-badge");
            if (badge) badge.textContent = `${avail}/${total} online`;
            const meta = group.querySelector(".team-group-meta");
            if (meta) meta.textContent = `${total} member${total !== 1 ? "s" : ""}`;
        });
    }

    // ── Admin View ─────────────────────────────────────────────────────

    async function loadAdminView() {
        try {
            [teams, members] = await Promise.all([fetchTeams(), fetchMembers()]);
            renderAdminView();
        } catch (err) {
            showError("Could not load admin data. Ensure the backend is running.");
            console.error(err);
        }
    }

    function renderAdminView() {
        // Populate team dropdown
        memberTeamSelect.innerHTML = `<option value="">— Unassigned —</option>`;
        teams.forEach(t => {
            memberTeamSelect.innerHTML += `<option value="${t.id}">${escapeHtml(t.name)}</option>`;
        });

        // Render teams list
        if (teams.length === 0) {
            adminTeamsList.innerHTML = `<p class="admin-list-empty">No teams created yet.</p>`;
        } else {
            adminTeamsList.innerHTML = teams.map(t => `
                <div class="admin-list-item" data-team-id="${t.id}">
                    <div class="admin-list-item-info">
                        <div class="admin-list-item-name">${escapeHtml(t.name)}</div>
                        <div class="admin-list-item-meta">${t.description || "No description"} · ${t.member_count} member${t.member_count !== 1 ? "s" : ""}</div>
                    </div>
                    <button class="btn-icon-danger btn-delete-team" data-team-id="${t.id}" data-team-name="${escapeHtml(t.name)}" aria-label="Delete team ${escapeHtml(t.name)}">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                        </svg>
                    </button>
                </div>
            `).join("");
        }

        // Render members list
        if (members.length === 0) {
            adminMembersList.innerHTML = `<p class="admin-list-empty">No members added yet.</p>`;
        } else {
            adminMembersList.innerHTML = members.map(m => `
                <div class="admin-list-item" data-user-id="${m.id}">
                    <div class="admin-list-item-info">
                        <div class="admin-list-item-name">${escapeHtml(m.name)}</div>
                        <div class="admin-list-item-meta">${m.team_name || "Unassigned"} · ${m.available ? "Available" : "Unavailable"}</div>
                    </div>
                    <button class="btn-icon-danger btn-delete-member" data-user-id="${m.id}" data-user-name="${escapeHtml(m.name)}" aria-label="Delete member ${escapeHtml(m.name)}">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                        </svg>
                    </button>
                </div>
            `).join("");
        }

        // Attach delete handlers
        adminTeamsList.querySelectorAll(".btn-delete-team").forEach(btn => {
            btn.addEventListener("click", async () => {
                const id = parseInt(btn.dataset.teamId, 10);
                const name = btn.dataset.teamName;
                const ok = await showConfirm("Delete Team", `Are you sure you want to delete "${name}"? All members will become unassigned.`);
                if (!ok) return;
                try {
                    await deleteTeam(id);
                    showToast(`Team "${name}" deleted.`, "success");
                    loadAdminView();
                } catch (err) {
                    showToast(err.message || "Delete failed.", "error");
                }
            });
        });

        adminMembersList.querySelectorAll(".btn-delete-member").forEach(btn => {
            btn.addEventListener("click", async () => {
                const id = parseInt(btn.dataset.userId, 10);
                const name = btn.dataset.userName;
                const ok = await showConfirm("Delete Member", `Are you sure you want to remove "${name}" from the team?`);
                if (!ok) return;
                try {
                    await deleteMember(id);
                    showToast(`Member "${name}" removed.`, "success");
                    loadAdminView();
                } catch (err) {
                    showToast(err.message || "Delete failed.", "error");
                }
            });
        });
    }

    // ── Admin Form Handlers ────────────────────────────────────────────

    formCreateTeam.addEventListener("submit", async (e) => {
        e.preventDefault();
        const name = teamNameInput.value.trim();
        const desc = teamDescInput.value.trim();
        if (!name) return;

        try {
            await createTeam(name, desc);
            showToast(`Team "${name}" created!`, "success");
            teamNameInput.value = "";
            teamDescInput.value = "";
            loadAdminView();
        } catch (err) {
            showToast(err.message || "Failed to create team.", "error");
        }
    });

    formAddMember.addEventListener("submit", async (e) => {
        e.preventDefault();
        const name = memberNameInput.value.trim();
        const teamId = memberTeamSelect.value ? parseInt(memberTeamSelect.value, 10) : null;
        if (!name) return;

        try {
            await createMember(name, teamId);
            showToast(`Member "${name}" added!`, "success");
            memberNameInput.value = "";
            memberTeamSelect.value = "";
            loadAdminView();
        } catch (err) {
            showToast(err.message || "Failed to add member.", "error");
        }
    });

    // ── Error dismiss ──────────────────────────────────────────────────
    errorDismissBtn.addEventListener("click", hideError);

    // ── Init ───────────────────────────────────────────────────────────

    async function init() {
        try {
            hideLoading();
            hideError();
            handleHash();
        } catch (err) {
            hideLoading();
            showError("Could not load application. Please ensure the backend is running.");
            console.error(err);
        }
    }

    init();
})();
