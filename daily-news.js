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

  function normalizeStoryUrl(value) {
    const safeUrl = safeHttpUrl(value);
    if (!safeUrl) return "";
    const url = new URL(safeUrl);
    url.hash = "";
    url.search = "";
    if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "");
    return url.href;
  }

  function normalizePlainText(value) {
    return String(value || "")
      .normalize("NFC")
      .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, "")
      .replace(/[\u00A0\u2000-\u200A\u202F\u205F]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function extractText(value) {
    const parser = new DOMParser();
    const document = parser.parseFromString(String(value || ""), "text/html");
    return normalizePlainText(document.body.textContent || "");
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

  async function fetchCategoryItems(category, range, excludedUrls) {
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
    const readItem = (item) => {
      const childText = (tagName) => {
        const nodes = item.getElementsByTagName(tagName);
        return nodes.length ? nodes[0].textContent.trim() : "";
      };
      const contentEncoded = Array.from(item.getElementsByTagName("*"))
        .find((element) => element.localName === "encoded");
      const description = childText("description");
      const rawContent = contentEncoded && contentEncoded.textContent || description;
      const sourceNode = Array.from(item.getElementsByTagName("*"))
        .find((element) => element.localName === "source");
      const enclosureNode = item.getElementsByTagName("enclosure")[0];
      const imageMetadata = {
        description,
        content: rawContent,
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
        title: extractText(childText("title")),
        summary: extractText(rawContent).slice(0, 700),
        url: safeHttpUrl(childText("link")),
        source: extractText(sourceNode && sourceNode.textContent || "VnExpress"),
        publishedAt: childText("pubDate"),
        images: extractImages(imageMetadata)
      };
    };

    let items = Array.from(xml.getElementsByTagName("item")).map(readItem)
      .filter((item) => item.title && item.url);
    if (range) {
      const start = new Date(`${range.startDate}T00:00:00`).getTime();
      const end = new Date(`${range.endDate}T23:59:59.999`).getTime();
      const seenUrls = new Set();
      items = items.filter((item) => {
        const published = Date.parse(item.publishedAt);
        return Number.isFinite(published) && published >= start && published <= end;
      }).sort((left, right) => Date.parse(right.publishedAt) - Date.parse(left.publishedAt))
        .filter((item) => {
          const normalizedUrl = normalizeStoryUrl(item.url);
          if (!normalizedUrl || seenUrls.has(normalizedUrl) ||
              (excludedUrls && excludedUrls.has(normalizedUrl))) return false;
          seenUrls.add(normalizedUrl);
          return true;
        }).slice(0, 2);
      if (items.length < 2) {
        throw new Error(`${category.title}: chỉ còn ${items.length} tin mới trong kỳ đã chọn; cần đủ 2 tin chưa xuất hiện ở bản tin tuần/tháng khác.`);
      }
      return items;
    }

    if (!items.length) throw new Error(`Không tìm thấy bài ${category.title} trong RSS.`);
    return [items[0]];
  }

  async function fetchCategory(category) {
    const items = await fetchCategoryItems(category);
    return items[0];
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
      const articles = Array.isArray(edition[category.key])
        ? edition[category.key]
        : (edition[category.key] ? [edition[category.key]] : []);
      if (!articles.length) return;
      const section = document.createElement("article");
      section.className = "daily-news-card";
      const heading = document.createElement("h2");
      heading.textContent = category.title;
      section.appendChild(heading);
      articles.forEach((article, index) => {
        const story = document.createElement("div");
        story.className = "digest-story";
        const title = document.createElement("h3");
        title.textContent = normalizePlainText(article.title);
        story.appendChild(title);
        if (article.summary) {
          const summary = document.createElement("p");
          summary.className = "daily-summary";
          summary.textContent = normalizePlainText(article.summary);
          story.appendChild(summary);
        }
        story.appendChild(createImageGallery(article.images));
        const source = document.createElement("p");
        source.className = "daily-source";
        source.textContent = `Tin ${index + 1} · Nguồn: ${article.source || "Google News"} · `;
        const link = document.createElement("a");
        link.href = safeHttpUrl(article.url);
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "Đọc bài gốc";
        source.appendChild(link);
        story.appendChild(source);
        section.appendChild(story);
      });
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
      empty.textContent = "Chưa có bản tin cho kỳ này.";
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

  async function getPreviouslyPublishedUrls(excludePeriod, excludeKey) {
    const periods = ["weekly", "monthly"];
    const snapshots = await Promise.all(periods.map((period) =>
      db.ref(`newsEditions/${period}`).once("value")
    ));
    const urls = new Set();
    snapshots.forEach((snapshot, periodIndex) => {
      const period = periods[periodIndex];
      const editions = snapshot.val() || {};
      Object.keys(editions).forEach((key) => {
        if (period === excludePeriod && key === excludeKey) return;
        const edition = editions[key] || {};
        categories.forEach((category) => {
          const stories = Array.isArray(edition[category.key])
            ? edition[category.key]
            : (edition[category.key] ? [edition[category.key]] : []);
          stories.forEach((story) => {
            const url = normalizeStoryUrl(story && story.url);
            if (url) urls.add(url);
          });
        });
      });
    });
    return urls;
  }

  function getDigestRange(period, startDate, endDate) {
    if (!isValidDate(startDate) || !isValidDate(endDate)) {
      throw new Error("Vui lòng chọn ngày bắt đầu và ngày kết thúc hợp lệ.");
    }
    if (startDate > endDate) throw new Error("Ngày bắt đầu không thể sau ngày kết thúc.");
    const start = new Date(`${startDate}T00:00:00`);
    const end = new Date(`${endDate}T00:00:00`);
    const isFullWeek = period === "weekly" &&
      ((start.getDay() + 6) % 7) === 0 &&
      Math.round((end.getTime() - start.getTime()) / 86400000) === 6;
    const monthStart = new Date(start.getFullYear(), start.getMonth(), 1);
    const monthEnd = new Date(start.getFullYear(), start.getMonth() + 1, 0);
    const isFullMonth = period === "monthly" &&
      startDate === localDateString(monthStart) &&
      endDate === localDateString(monthEnd);
    return {
      startDate,
      endDate,
      key: isFullWeek
        ? startDate
        : (isFullMonth
          ? `${startDate.slice(0, 7)}`
          : `${startDate}_${endDate}`)
    };
  }

  async function publishDigest(period) {
    const button = document.getElementById(period === "weekly" ? "publishWeeklyDigest" : "publishMonthlyDigest");
    const startDate = document.getElementById("digestStartDate").value;
    const endDate = document.getElementById("digestEndDate").value;
    let range;
    try {
      range = getDigestRange(period, startDate, endDate);
    } catch (error) {
      setStatus("digestAdminStatus", error.message, true);
      return;
    }
    button.disabled = true;
    setStatus("digestAdminStatus", "Đang kiểm tra bản tin đã đăng và tìm 2 tin mới cho từng mục...", false);
    try {
      const usedUrls = await getPreviouslyPublishedUrls(period, range.key);
      const results = [];
      for (const category of categories) {
        const stories = await fetchCategoryItems(category, range, usedUrls);
        stories.forEach((story) => usedUrls.add(normalizeStoryUrl(story.url)));
        results.push(stories);
      }
      const edition = {
        period,
        key: range.key,
        startDate: range.startDate,
        endDate: range.endDate,
        world: results[0],
        domestic: results[1],
        sports: results[2],
        updatedAt: new Date().toISOString()
      };
      await db.ref(`newsEditions/${period}/${range.key}`).set(edition);
      renderEdition(edition, document.getElementById("digestAdminPreview"));
      await loadAdminDigestArchive();
      setStatus("digestAdminStatus", "Đã tạo và đăng bản tin. Bản tin đã hiển thị trên trang tổng hợp.", false);
    } catch (error) {
      const permissionDenied = error.code === "PERMISSION_DENIED" ||
        /PERMISSION_DENIED/i.test(error.message || "");
      const message = permissionDenied
        ? "Firebase từ chối quyền ghi newsEditions. Hãy Publish Rules mới trong đúng Realtime Database và xác nhận tài khoản đang đăng nhập có UID trùng với adminUid trong app-config.js."
        : error.message;
      setStatus("digestAdminStatus", `Không thể tạo bản tin: ${message}`, true);
    } finally {
      button.disabled = false;
    }
  }

  async function loadAdminDigestArchive() {
    const container = document.getElementById("digestAdminArchive");
    if (!container) return;
    try {
      const periods = ["weekly", "monthly"];
      const snapshots = await Promise.all(periods.map((period) =>
        db.ref(`newsEditions/${period}`).once("value")
      ));
      container.replaceChildren();
      let total = 0;
      snapshots.forEach((snapshot, periodIndex) => {
        const period = periods[periodIndex];
        const editions = snapshot.val() || {};
        const entries = Object.keys(editions).map((key) => ({ key, edition: editions[key] || {} }))
          .sort((left, right) => (right.edition.startDate || right.key).localeCompare(left.edition.startDate || left.key));
        if (!entries.length) return;
        const heading = document.createElement("h4");
        heading.textContent = period === "weekly" ? "Bản tin tuần" : "Bản tin tháng";
        container.appendChild(heading);
        entries.forEach(({ key, edition }) => {
          total += 1;
          const row = document.createElement("div");
          row.className = "digest-admin-row";
          const label = document.createElement("span");
          label.textContent = formatDigestPeriod(period, edition, key);
          const remove = document.createElement("button");
          remove.className = "btn btn-secondary";
          remove.type = "button";
          remove.textContent = "Xóa bản tin";
          remove.addEventListener("click", () => deleteDigestEdition(period, key, label.textContent, remove));
          row.append(label, remove);
          container.appendChild(row);
        });
      });
      if (!total) {
        const empty = document.createElement("p");
        empty.textContent = "Chưa có bản tin tuần hoặc tháng nào được đăng.";
        container.appendChild(empty);
      }
    } catch (error) {
      setStatus("digestAdminStatus", `Không thể tải danh sách bản tin: ${error.message}`, true);
    }
  }

  async function deleteDigestEdition(period, key, label, button) {
    if (!window.confirm(`Xóa ${label}? Tin trong kỳ này sẽ không còn xuất hiện trong kho bản tin.`)) return;
    button.disabled = true;
    setStatus("digestAdminStatus", "Đang xóa bản tin...", false);
    try {
      await db.ref(`newsEditions/${period}/${key}`).remove();
      await loadAdminDigestArchive();
      setStatus("digestAdminStatus", `Đã xóa ${label}.`, false);
    } catch (error) {
      button.disabled = false;
      setStatus("digestAdminStatus", `Không thể xóa bản tin: ${error.message}`, true);
    }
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
    const title = document.getElementById("dailyPageTitle");
    if (title) title.textContent = "Bản tin theo ngày";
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

  function formatDigestPeriod(period, edition, key) {
    let startDate = edition.startDate || key;
    let endDate = edition.endDate || key;
    if (period === "weekly" && !edition.endDate && /^\d{4}-\d{2}-\d{2}$/.test(key)) {
      const end = new Date(`${key}T00:00:00`);
      end.setDate(end.getDate() + 6);
      endDate = localDateString(end);
    }
    const [startYear, startMonth, startDay] = startDate.split("-");
    const [endYear, endMonth, endDay] = endDate.split("-");
    const rangeLabel = startYear === endYear && startMonth === endMonth
      ? `${startDay}–${endDay}/${startMonth}/${startYear}`
      : `${startDay}/${startMonth}/${startYear}–${endDay}/${endMonth}/${endYear}`;
    if (period === "monthly") {
      if (!edition.startDate && /^\d{4}-\d{2}$/.test(key)) {
        return `Tháng ${key.slice(5, 7)}/${key.slice(0, 4)}`;
      }
      const monthStart = new Date(startYear, Number(startMonth) - 1, 1);
      const monthEnd = new Date(startYear, Number(startMonth), 0);
      if (startMonth === endMonth && startYear === endYear &&
          startDate === localDateString(monthStart) && endDate === localDateString(monthEnd)) {
        return `Tháng ${startMonth}/${startYear}`;
      }
      return startMonth === endMonth && startYear === endYear
        ? `Tháng ${startMonth}/${startYear} · ${rangeLabel}`
        : `Bản tin tháng · ${rangeLabel}`;
    }
    if (startYear === endYear && startMonth === endMonth) {
      return `Tuần ${rangeLabel}`;
    }
    return `Tuần ${rangeLabel}`;
  }

  function countDigestStories(edition) {
    return categories.reduce((count, category) => {
      const stories = edition[category.key];
      return count + (Array.isArray(stories) ? stories.length : (stories ? 1 : 0));
    }, 0);
  }

  function renderDigestArchive(period, editions, container) {
    container.replaceChildren();
    const entries = Object.keys(editions).map((key) => ({ key, edition: editions[key] || {} }))
      .sort((left, right) => (right.edition.startDate || right.key).localeCompare(left.edition.startDate || left.key));
    if (!entries.length) {
      const empty = document.createElement("p");
      empty.textContent = `Chưa có bản tin ${period === "weekly" ? "tuần" : "tháng"} nào được đăng.`;
      container.appendChild(empty);
      return;
    }
    const grid = document.createElement("div");
    grid.className = "digest-archive-grid";
    entries.forEach(({ key, edition }) => {
      const card = document.createElement("a");
      card.className = "digest-archive-card";
      card.href = `daily.html?period=${encodeURIComponent(period)}&key=${encodeURIComponent(key)}`;
      const title = document.createElement("h2");
      title.textContent = formatDigestPeriod(period, edition, key);
      const count = document.createElement("p");
      count.textContent = `${countDigestStories(edition)} tin nổi bật`;
      const action = document.createElement("span");
      action.className = "digest-archive-action";
      action.textContent = "Đọc bản tin →";
      card.append(title, count, action);
      grid.appendChild(card);
    });
    container.appendChild(grid);
  }

  async function loadPublicDigest(period, key) {
    const content = document.getElementById("dailyNewsContent");
    const title = document.getElementById("dailyPageTitle");
    const label = period === "weekly" ? "tuần" : "tháng";
    const dailyControls = document.getElementById("publicDailyControls");
    const backButton = document.getElementById("digestArchiveBack");
    if (dailyControls) dailyControls.hidden = true;
    if (backButton) {
      backButton.hidden = !key;
      backButton.href = `daily.html?period=${encodeURIComponent(period)}`;
    }
    if (title) title.textContent = key ? `Bản tin theo ${label}` : `Lưu trữ bản tin theo ${label}`;
    setStatus("dailyViewStatus", "Đang tải bản tin...", false);
    try {
      if (!key) {
        const snapshot = await db.ref(`newsEditions/${period}`).once("value");
        renderDigestArchive(period, snapshot.val() || {}, content);
        setStatus("dailyViewStatus", "", false);
        return;
      }
      const validKey = /^\d{4}-\d{2}-\d{2}(?:_\d{4}-\d{2}-\d{2})?$/.test(key) ||
        (period === "monthly" && /^\d{4}-\d{2}$/.test(key));
      if (!validKey) throw new Error("Mã kỳ bản tin không hợp lệ.");
      const snapshot = await db.ref(`newsEditions/${period}/${key}`).once("value");
      const edition = snapshot.val();
      if (!edition) {
        content.replaceChildren();
        setStatus("dailyViewStatus", `Không tìm thấy bản tin ${label} đã chọn.`, true);
        return;
      }
      if (title) title.textContent = formatDigestPeriod(period, edition, key);
      renderEdition(edition, content);
      setStatus("dailyViewStatus", `${countDigestStories(edition)} tin nổi bật`, false);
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

    const digestStartDate = document.getElementById("digestStartDate");
    if (digestStartDate) {
      const today = localDateString(new Date());
      digestStartDate.value = today;
      document.getElementById("digestEndDate").value = today;
      document.getElementById("publishWeeklyDigest").addEventListener("click", () => publishDigest("weekly"));
      document.getElementById("publishMonthlyDigest").addEventListener("click", () => publishDigest("monthly"));
      loadAdminDigestArchive();
    }

    const viewDate = document.getElementById("dailyViewDate");
    if (viewDate) {
      const requestedDate = new URLSearchParams(window.location.search).get("date");
      viewDate.value = isValidDate(requestedDate || "") ? requestedDate : localDateString(new Date());
      const requestedPeriod = new URLSearchParams(window.location.search).get("period");
      const period = requestedPeriod === "weekly" || requestedPeriod === "monthly"
        ? requestedPeriod
        : "daily";
      const requestedKey = new URLSearchParams(window.location.search).get("key");
      document.querySelectorAll("[data-public-period]").forEach((button) => {
        button.classList.toggle("active", button.dataset.publicPeriod === period);
        button.addEventListener("click", () => {
          const nextPeriod = button.dataset.publicPeriod;
          const query = new URLSearchParams({ period: nextPeriod });
          if (nextPeriod === "daily") query.set("date", viewDate.value);
          window.history.replaceState(null, "", `daily.html?${query.toString()}`);
          document.querySelectorAll("[data-public-period]").forEach((item) => {
            item.classList.toggle("active", item === button);
          });
          if (nextPeriod === "daily") {
            document.getElementById("digestArchiveBack").hidden = true;
            document.getElementById("publicDailyControls").hidden = false;
            loadPublicEdition();
          } else {
            loadPublicDigest(nextPeriod);
          }
        });
      });
      viewDate.addEventListener("change", () => {
        const selectedPeriod = new URLSearchParams(window.location.search).get("period") || period;
        if (selectedPeriod === "weekly" || selectedPeriod === "monthly") loadPublicDigest(selectedPeriod);
        else loadPublicEdition();
      });
      if (period === "daily") loadPublicEdition();
      else loadPublicDigest(period, requestedKey);
    }

    if (document.getElementById("dailyHomePreview")) {
      loadHomeEdition();
    }
  });
})();
