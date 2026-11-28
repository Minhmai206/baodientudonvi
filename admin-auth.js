document.addEventListener("DOMContentLoaded", function () {
  const status = document.getElementById("adminAuthStatus");
  const adminApp = document.getElementById("adminApp");
  const adminUid = window.APP_CONFIG && window.APP_CONFIG.adminUid;
  const auth = firebase.auth();
  const logoutButton = document.getElementById("adminLogout");

  logoutButton.addEventListener("click", function () {
    auth.signOut().then(function () {
      window.location.replace("login.html");
    }).catch(function (error) {
      status.textContent = `Không thể đăng xuất: ${error.message}`;
    });
  });

  if (!adminUid) {
    status.textContent = "Chưa cấu hình UID admin trong app-config.js.";
    return;
  }

  auth.onAuthStateChanged(function (user) {
    if (!user) {
      window.location.replace("login.html");
      return;
    }

    if (user.uid !== adminUid) {
      auth.signOut().then(function () {
        window.location.replace("login.html");
      }).catch(function (error) {
        status.textContent = `Không thể đăng xuất tài khoản này: ${error.message}`;
      });
      return;
    }

    adminApp.hidden = false;
    status.textContent = `Đã đăng nhập: ${user.email || user.uid}`;
  }, function (error) {
    status.textContent = `Lỗi xác thực admin: ${error.message}`;
  });
});
