(function () {
  const categories = [
    { key: "world", title: "Tin thế giới" },
    { key: "domestic", title: "Tin trong nước" },
    { key: "sports", title: "Tin thể thao" }
  ];

  function localDateString(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function isValidDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    return localDateString(new Date(`${value}T00:00:00`)) === value;
  }

  function safeHttpUrl(value) {
    try {
      const candidate = String(value || "").trim();
      const url = new URL(candidate.indexOf("//") === 0 ? `https:${candidate}` : candidate);
      return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
    } catch (error) {
      return "";
    }
  }

  function extractText(value) {
    const parser = new DOMParser();
    const document = parser.parseFromString(String(value || ""), "text/html");
    return (document.body.textContent || "").replace(/\s+/g, " ").trim();
  }

  function extractImages(item) {
    const images = [];
    const addImage = (value) => {
      const image = safeHttpUrl(value);
      if (image && !images.includes(image)) images.push(image);
    };

    addImage(item.thumbnail);
    (item.images || []).forEach(addImage);
    if (item.enclosure && item.enclosure.link &&
        (!item.enclosure.type || item.enclosure.type.indexOf("image/") === 0)) {
      addImage(item.enclosure.link);
    }

    const parser = new DOMParser();
    ["content", "description"].forEach((field) => {
      const document = parser.parseFromString(String(item[field] || ""), "text/html");
      document.querySelectorAll("img").forEach((image) => {
        addImage(image.getAttribute("src") || image.getAttribute("data-src"));
      });
    });
    return images;
  }

  async function fetchCategory(category) {
    const workerUrl = window.APP_CONFIG && window.APP_CONFIG.dailyRssWorkerUrl;
    if (!workerUrl || workerUrl.indexOf("https://") !== 0) {
      throw new Error("Chưa cấu hình URL Cloudflare Worker trong app-config.js.");
    }

    const endpoint = new URL(workerUrl);
    endpoint.searchParams.set("category", category.key);
    const response = await fetch(endpoint.href);
    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Không thể lấy ${category.title} (HTTP ${response.status}): ${errorText}`);
    }

    const xmlText = await response.text();
    const xml = new DOMParser().parseFromString(xmlText, "application/xml");
    if (xml.querySelector("parsererror")) {
      throw new Error(`Nguồn RSS ${category.title} trả về dữ liệu không hợp lệ.`);
    }
    const item = xml.getElementsByTagName("item")[0];
    if (!item) throw new Error(`Không tìm thấy bài ${category.title} trong RSS.`);
    const childText = (tagName) => {
      const nodes = item.getElementsByTagName(tagName);
      return nodes.length ? nodes[0].textContent.trim() : "";
    };

    const title = childText("title");
    const rawLink = childText("link");
    const link = safeHttpUrl(rawLink);
    if (!link) throw new Error(`Liên kết bài ${category.title} không hợp lệ.`);
    const description = childText("description");
    const contentEncoded = Array.from(item.getElementsByTagName("*"))
      .find((element) => element.localName === "encoded");
    const rawSummary = description || (contentEncoded && contentEncoded.textContent) || "";
    const sourceNode = Array.from(item.getElementsByTagName("*"))
      .find((element) => element.localName === "source");
    const enclosureNode = item.getElementsByTagName("enclosure")[0];
    const imageMetadata = {
      description: rawSummary,
      content: rawSummary,
      enclosure: enclosureNode ? {
        link: enclosureNode.getAttribute("url"),
        type: enclosureNode.getAttribute("type")
      } : null,
      images: []
    };
    Array.from(item.getElementsByTagName("*")).forEach((element) => {
      if (element.localName === "content" && element.getAttribute("url")) {
        imageMetadata.images.push(element.getAttribute("url"));
      }
    });
    return {
      title: extractText(title),
      summary: extractText(rawSummary).slice(0, 900),
      url: link,
      source: extractText(sourceNode && sourceNode.textContent || "VnExpress"),
      publishedAt: childText("pubDate"),
      images: extractImages(imageMetadata)
    };
  }

  async function readEdition(date) {
    const snapshot = await db.ref(`dailyNews/${date}`).once("value");
    return snapshot.val() || { date, unit: { title: "", body: "", images: [] } };
  }

  function getUnitFromForm() {
    const title = document.getElementById("unitNewsTitle").value.trim();
    const body = document.getElementById("unitNewsBody").value.trim();
    const imageText = document.getElementById("unitNewsImages").value.trim();
    const images = imageText.split(/\r?\n/).map((value) => safeHttpUrl(value.trim())).filter(Boolean);

    if ((title || body || imageText) && (!title || !body)) {
      throw new Error("Nếu thêm tin đơn vị, vui lòng nhập cả tiêu đề và nội dung.");
    }
    if (imageText && images.length !== imageText.split(/\r?\n/).filter((value) => value.trim()).length) {
      throw new Error("Một hoặc nhiều link ảnh tin đơn vị không hợp lệ (chỉ nhận link HTTP/HTTPS).");
    }
    return { title, body, images };
  }

  function setStatus(id, message, isError) {
    const element = document.getElementById(id);
    if (!element) return;
    element.textContent = message;
    element.classList.toggle("daily-error", Boolean(isError));
  }

  function createImageGallery(images, className) {
    const gallery = document.createElement("div");
    gallery.className = className || "daily-image-gallery";
    (images || []).forEach((rawUrl) => {
      const url = safeHttpUrl(rawUrl);
      if (!url) return;
      const image = document.createElement("img");
      image.src = url;
      image.alt = "Ảnh bản tin";
      image.loading = "lazy";
      gallery.appendChild(image);
    });
    return gallery;
  }

  function renderEdition(edition, container) {
    container.replaceChildren();
    categories.forEach((category) => {
      const article = edition[category.key];
      if (!article) return;
      const section = document.createElement("article");
      section.className = "daily-news-card";
      const heading = document.createElement("h2");
      heading.textContent = category.title;
      const title = document.createElement("h3");
      title.textContent = article.title || "";
      section.append(heading, title);
      if (article.summary) {
        const summary = document.createElement("p");
        summary.textContent = article.summary;
        section.appendChild(summary);
      }
      section.appendChild(createImageGallery(article.images));
      const source = document.createElement("p");
      source.className = "daily-source";
      source.textContent = `Nguồn: ${article.source || "Google News"} · `;
      const link = document.createElement("a");
      link.href = safeHttpUrl(article.url);
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "Đọc bài gốc";
      source.appendChild(link);
      section.appendChild(source);
      container.appendChild(section);
    });

    if (edition.unit && (edition.unit.title || edition.unit.body || (edition.unit.images || []).length)) {
      const section = document.createElement("article");
      section.className = "daily-news-card";
      const heading = document.createElement("h2");
      heading.textContent = "Tin đơn vị";
      section.appendChild(heading);
      if (edition.unit.title) {
        const title = document.createElement("h3");
        title.textContent = edition.unit.title;
        section.appendChild(title);
      }
      if (edition.unit.body) {
        const body = document.createElement("p");
        body.className = "daily-unit-body";
        body.textContent = edition.unit.body;
        section.appendChild(body);
      }
      section.appendChild(createImageGallery(edition.unit.images));
      container.appendChild(section);
    }
    if (!container.childElementCount) {
      const empty = document.createElement("p");
      empty.textContent = "Chưa có bản tin cho ngày này.";
      container.appendChild(empty);
    }
  }

  function fillUnitForm(edition) {
    const unit = edition.unit || {};
    document.getElementById("unitNewsTitle").value = unit.title || "";
    document.getElementById("unitNewsBody").value = unit.body || "";
    document.getElementById("unitNewsImages").value = (unit.images || []).join("\n");
  }

  async function loadAdminEdition() {
    const date = document.getElementById("dailyDate").value;
    if (!isValidDate(date)) {
      setStatus("dailyAdminStatus", "Ngày không hợp lệ.", true);
      return;
    }
    setStatus("dailyAdminStatus", "Đang tải bản tin...", false);
    try {
      const edition = await readEdition(date);
      fillUnitForm(edition);
      renderEdition(edition, document.getElementById("dailyAdminPreview"));
      setStatus("dailyAdminStatus", "Đã tải bản tin.", false);
    } catch (error) {
      setStatus("dailyAdminStatus", `Lỗi tải bản tin: ${error.message}`, true);
    }
  }

  async function saveEdition(edition, successMessage) {
    await db.ref(`dailyNews/${edition.date}`).set(edition);
    renderEdition(edition, document.getElementById("dailyAdminPreview"));
    setStatus("dailyAdminStatus", successMessage, false);
  }

  async function refreshDailyEdition() {
    const button = document.getElementById("refreshDailyNews");
    const date = document.getElementById("dailyDate").value;
    if (!isValidDate(date)) {
      setStatus("dailyAdminStatus", "Ngày không hợp lệ.", true);
      return;
    }
    button.disabled = true;
    setStatus("dailyAdminStatus", "Đang lấy tin thế giới, trong nước và thể thao...", false);
    try {
      const [world, domestic, sports, existing] = await Promise.all([
        fetchCategory(categories[0]),
        fetchCategory(categories[1]),
        fetchCategory(categories[2]),
        readEdition(date)
      ]);
      const unit = getUnitFromForm();
      await saveEdition({
        date,
        world,
        domestic,
        sports,
        unit: unit.title || unit.body || unit.images.length ? unit : existing.unit || { title: "", body: "", images: [] },
        updatedAt: new Date().toISOString()
      }, "Đã tự động cập nhật và đăng bản tin.");
    } catch (error) {
      setStatus("dailyAdminStatus", `Không thể cập nhật bản tin: ${error.message}`, true);
    } finally {
      button.disabled = false;
    }
  }

  async function publishDailyEdition() {
    const button = document.getElementById("saveDailyNews");
    const date = document.getElementById("dailyDate").value;
    if (!isValidDate(date)) {
      setStatus("dailyAdminStatus", "Ngày không hợp lệ.", true);
      return;
    }
    button.disabled = true;
    setStatus("dailyAdminStatus", "Đang lưu bản tin...", false);
    try {
      const [existing, unit] = await Promise.all([readEdition(date), Promise.resolve(getUnitFromForm())]);
      await saveEdition(Object.assign({}, existing, {
        date,
        unit,
        updatedAt: new Date().toISOString()
      }), "Đã lưu / đăng bản tin. Tin đơn vị có thể để trống.");
    } catch (error) {
      setStatus("dailyAdminStatus", `Không thể lưu bản tin: ${error.message}`, true);
    } finally {
      button.disabled = false;
    }
  }

  async function loadPublicEdition() {
    const date = document.getElementById("dailyViewDate").value;
    if (!isValidDate(date)) {
      setStatus("dailyViewStatus", "Ngày không hợp lệ.", true);
      return;
    }
    setStatus("dailyViewStatus", "Đang tải bản tin...", false);
    try {
      const edition = await readEdition(date);
      renderEdition(edition, document.getElementById("dailyNewsContent"));
      setStatus("dailyViewStatus", "", false);
    } catch (error) {
      setStatus("dailyViewStatus", `Lỗi tải bản tin: ${error.message}`, true);
    }
  }

  async function loadHomeEdition() {
    const date = localDateString(new Date());
    const preview = document.getElementById("dailyHomePreview");
    const link = document.getElementById("dailyHomeLink");
    setStatus("dailyHomeStatus", "Đang tải bản tin...", false);
    if (link) link.href = `daily.html?date=${encodeURIComponent(date)}`;
    try {
      const edition = await readEdition(date);
      renderEdition(edition, preview);
      setStatus("dailyHomeStatus", `Bản tin ngày ${new Date(`${date}T00:00:00`).toLocaleDateString("vi-VN")}`, false);
    } catch (error) {
      setStatus("dailyHomeStatus", `Không thể tải bản tin: ${error.message}`, true);
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    const adminDate = document.getElementById("dailyDate");
    if (adminDate) {
      adminDate.value = localDateString(new Date());
      adminDate.addEventListener("change", loadAdminEdition);
      document.getElementById("refreshDailyNews").addEventListener("click", refreshDailyEdition);
      document.getElementById("saveDailyNews").addEventListener("click", publishDailyEdition);
      loadAdminEdition();
    }

    const viewDate = document.getElementById("dailyViewDate");
    if (viewDate) {
      const requestedDate = new URLSearchParams(window.location.search).get("date");
      viewDate.value = isValidDate(requestedDate || "") ? requestedDate : localDateString(new Date());
      viewDate.addEventListener("change", loadPublicEdition);
      loadPublicEdition();
    }

    if (document.getElementById("dailyHomePreview")) {
      loadHomeEdition();
    }
  });
})();
