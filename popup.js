const checkbox = document.getElementById("showRoiPerDay");

chrome.storage.sync.get({ showRoiPerDay: true }, (items) => {
  checkbox.checked = items.showRoiPerDay;
});

checkbox.addEventListener("change", () => {
  chrome.storage.sync.set({ showRoiPerDay: checkbox.checked });
});
