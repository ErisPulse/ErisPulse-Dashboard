// ErisPulse Dashboard – pages/cli-commands
// 配置管理页「CLI」tab：已注册外部命令只读清单。命令经 erispulse.cli.commands
// 入口点注册（Command 子类），后端 GET /api/cli/commands 只读发现；
// 展示名/描述/别名/来源包与链接，无注册命令时给出空态与商店入口。

export async function loadCliCommands() {
  var body = document.getElementById("cliConfigBody");
  if (!body) return;
  body.innerHTML =
    '<div class="cfg-skeleton">' +
    '<div class="skeleton skeleton-text" style="width:38%"></div>' +
    '<div class="skeleton skeleton-text" style="width:72%"></div>' +
    '<div class="skeleton skeleton-text" style="width:56%"></div>' +
    "</div>";
  var d = await api("/api/cli/commands");
  var cmds = (d && d.commands) || [];
  if (!cmds.length) {
    body.innerHTML =
      '<div class="empty-state"><p>' +
      esc(t("cli_empty")) +
      '</p><p class="fw-desc">' +
      esc(t("cli_empty_hint")) +
      '</p><button class="empty-action" onclick="go(\'store\')">' +
      esc(t("store")) +
      "</button></div>";
    return;
  }
  var html =
    '<div class="card cfg-gap-card"><div class="card-header">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>' +
    "<span>" +
    esc(t("cli_list_title")) +
    '</span><span class="chip chip-pr">' +
    cmds.length +
    "</span></div>" +
    '<div class="cli-cmd-list">';
  cmds.forEach(function (c) {
    var aliases = (c.aliases || [])
      .map(function (a) {
        return '<span class="chip">' + esc(a) + "</span>";
      })
      .join("");
    var src = c.url
      ? '<a href="' +
        esc(c.url) +
        '" target="_blank" rel="noopener">' +
        esc(c.package || c.url) +
        "</a>"
      : esc(c.package || "-");
    html +=
      '<div class="cli-cmd-row">' +
      '<div class="cli-cmd-head"><code class="cli-cmd-name">epsdk ' +
      esc(c.name) +
      "</code>" +
      aliases +
      '<span class="chip chip-cat">' +
      esc(c.category || "misc") +
      "</span></div>" +
      '<div class="cli-cmd-desc">' +
      esc(c.description || "") +
      "</div>" +
      '<div class="cli-cmd-src">' +
      esc(t("cli_col_source")) +
      ": " +
      src +
      "</div></div>";
  });
  html += "</div></div>";
  body.innerHTML = html;
}

// 安装引导跳转：配置管理页 CLI tab
export function gotoCliConfig() {
  if (!authed) return showLogin();
  go("config");
  var btn = document.querySelector('#p-config [data-tab="cfg-cli"]');
  if (btn) btn.click();
}