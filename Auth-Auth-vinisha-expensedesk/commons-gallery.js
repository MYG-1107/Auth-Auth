(() => {
  const cards = Array.from(document.querySelectorAll("[data-commons-query]"));
  const api = "https://commons.wikimedia.org/w/api.php";
  function stripMarkup(value) {
    const node = document.createElement("div");
    node.innerHTML = value || "";
    return (node.textContent || "").trim();
  }
  async function getImage(query) {
    const params = new URLSearchParams({
      action:"query", generator:"search",
      gsrsearch:"filetype:bitmap " + query,
      gsrnamespace:"6", gsrlimit:"10", prop:"imageinfo",
      iiprop:"url|extmetadata", iiurlwidth:"900",
      iiextmetadatafilter:"LicenseShortName|Artist",
      format:"json", origin:"*"
    });
    const response = await fetch(api + "?" + params.toString(), {mode:"cors"});
    if (!response.ok) throw new Error("Wikimedia image search failed: " + response.status);
    const data = await response.json();
    for (const page of Object.values(data.query?.pages || {})) {
      const info = page.imageinfo?.[0];
      if (!info || !info.thumburl || !info.descriptionurl) continue;
      if (!info.thumburl.startsWith("https://upload.wikimedia.org/")) continue;
      const ext = info.extmetadata || {};
      const license = stripMarkup(ext.LicenseShortName?.value || "");
      if (!license) continue;
      return {src:info.thumburl,pageUrl:info.descriptionurl,license,artist:stripMarkup(ext.Artist?.value || "")};
    }
    throw new Error("No image with a displayed license was found for: " + query);
  }
  async function loadCard(card) {
    const frame = card.querySelector(".image-frame");
    const credit = card.querySelector(".image-credit");
    try {
      const result = await getImage(card.dataset.commonsQuery);
      const image = document.createElement("img");
      image.src = result.src;
      image.alt = card.dataset.imageAlt || "Expense approval and finance workflow illustration";
      image.loading = "lazy";
      image.decoding = "async";
      image.width = 900;
      image.height = 630;
      const link = document.createElement("a");
      link.href = result.pageUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.setAttribute("aria-label", "Open original image and license information on Wikimedia Commons");
      link.appendChild(image);
      frame.replaceChildren(link);
      credit.href = result.pageUrl;
      credit.textContent = "Wikimedia Commons · " + result.license + (result.artist ? " · " + result.artist : "");
    } catch (error) {
      frame.classList.add("image-placeholder");
      frame.textContent = "Image temporarily unavailable from Wikimedia Commons.";
      credit.href = "https://commons.wikimedia.org/";
      credit.textContent = "Browse Wikimedia Commons";
    }
  }
  // Search sequentially to be considerate of the public Commons API.
  (async () => { for (const card of cards) await loadCard(card); })();
})();