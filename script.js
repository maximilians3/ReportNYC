
 // 1. SUPABASE SETUP
const SUPABASE_URL = "https://ecnwfnvuyctqmypmvkrm.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_u9Jfw4F6ggcjf6ox5To3Fw_4tUXHbHR";


const supabaseReady = SUPABASE_URL !== "YOUR_SUPABASE_URL" && SUPABASE_ANON_KEY !== "YOUR_SUPABASE_ANON_KEY";
const supabaseClient = supabaseReady ? window.supabase.createClient(
    SUPABASE_URL, SUPABASE_ANON_KEY
): null;


//2. NAV ACTIVE-LINK HIGHLIGHTING
function highlightActiveNavLink() {
    const currentPage = window.location.pathname.split("/").pop() || "index.html";
    document.querySelectorAll(".nav-links a").forEach((link) => {
        const linkPage = link.getAttribute("href");
        if (linkPage === currentPage) {
            link.classList.add("active");
            link.setAttribute("aria-current", "page");
        } else {
            link.classList.remove("active");
            link.removeAttribute("aria-current");
        }
    });
}



//3. LEAFLET MAP SETUP

let map = null;
let selectedMarker = null; // the pin for the report currently being filled out

const ISSUE_TYPE_ICONS = {
    "Noise": "🔊",
    "Pothole": "🕳️",
    "Building Safety": "🏚️",
    "Public Safety": "🚨",
    "Park Safety": "🌳"
};

function makeEmojiIcon(emoji) {
    // Using a divIcon with an emoji instead of Leaflet's default marker
    // image means each issue type gets a distinct pin without needing to
    // source/host custom icon image files.
    return L.divIcon({
        html: `<div class="emoji-marker">${emoji}</div>`,
        className: "",
        iconSize: [30, 30]
    });
}

function initMap() {
    const mapEl = document.getElementById("map");
    if (!mapEl) return;

    map = L.map("map").setView([40.7128, -74.006], 12); // default center: NYC

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxZoom: 19
    }).addTo(map);
}

// Reverse geocoding via Nominatim: turns coordinates into a street address.
async function reverseGeocode(lat, lng) {
    try {
        const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`;
        const response = await fetch(url);
        const result = await response.json();
        return result.display_name || "";
    } catch (err) {
        console.error("Reverse geocoding failed:", err);
        return "";
    }
}

function setSelectedLocation(lat, lng, address) {
    document.getElementById("latitude").value = lat;
    document.getElementById("longitude").value = lng;
    document.getElementById("address").value = address || "";
    document.getElementById("address-input").value = address || "";

    if (selectedMarker) {
        map.removeLayer(selectedMarker);
    }
    selectedMarker = L.marker([lat, lng], { draggable: true }).addTo(map);

    // Lets the user fine-tune the exact spot by dragging the pin.
    selectedMarker.on("dragend", async () => {
        const pos = selectedMarker.getLatLng();
        document.getElementById("latitude").value = pos.lat;
        document.getElementById("longitude").value = pos.lng;

        const newAddress = await reverseGeocode(pos.lat, pos.lng);
        document.getElementById("address").value = newAddress;
        document.getElementById("address-input").value = newAddress;
    });
    map.setView([lat, lng], 15);
}


   //4. "USE MY LOCATION" (browser Geolocation API)

function handleUseLocation() {
    if (!navigator.geolocation) {
        showFormStatus("Geolocation isn't supported on this device/browser.", "error");
        return;
    }
    navigator.geolocation.getCurrentPosition(
        async (position) => {
            const { latitude, longitude } = position.coords;
            setSelectedLocation(latitude, longitude, "");

            showFormStatus("Looking up address...", "");
            const address = await reverseGeocode(latitude, longitude);
            document.getElementById("address").value = address;
            document.getElementById("address-input").value = address;
            showFormStatus("", "");
        },
        () => {
            // Permission denied or no fix available - degrade gracefully
            // to the manual address input instead of leaving the user stuck.
            showFormStatus("Couldn't get your location. Try typing an address instead.", "error");
        }
    );
}


//5. ADDRESS LOOKUP (Nominatim geocoding API)

// Uses OpenStreetMap's free Nominatim geocoder. It's rate-limited to
// roughly 1 request/second and requires attribution (already covered by
// the map tile attribution above). Fine for a class demo; not intended
// for high-traffic production use per Nominatim's usage policy.
async function handleFindAddress() {
    const query = document.getElementById("address-input").value.trim();
    if (!query) return;

    showFormStatus("Looking up address...", "");
    try {
        const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query + ", New York, NY")}`;
        const response = await fetch(url);
        const results = await response.json();

        if (results.length === 0) {
            showFormStatus("Couldn't find that address. Try being more specific.", "error");
            return;
        }

        const { lat, lon, display_name } = results[0];
        setSelectedLocation(parseFloat(lat), parseFloat(lon), display_name);
        showFormStatus("", "");
    } catch (err) {
        showFormStatus("Address lookup failed. Check your connection and try again.", "error");
    }
}


 // 6. LOAD + DISPLAY EXISTING REPORTS FROM SUPABASE

async function loadReports() {
    if (!supabaseClient) return; // credentials not filled in yet - nothing to load

    const { data, error } = await supabaseClient
        .from("reports")
        .select("*")
        .order("created_at", { ascending: false });

    if (error) {
        console.error("Failed to load reports:", error.message);
        return;
    }

    const list = document.getElementById("reports-list");
    if (list) list.innerHTML = "";

    data.forEach((report) => {
        addReportMarker(report);
        addReportListItem(report);
    });
}

function addReportMarker(report) {
    if (!map || report.latitude == null || report.longitude == null) return;
    const icon = makeEmojiIcon(ISSUE_TYPE_ICONS[report.issue_type] || "📍");
    const marker = L.marker([report.latitude, report.longitude], { icon }).addTo(map);
    const imageHtml = report.image_url
        ? `<img src="${report.image_url}" alt="${report.issue_type}" style="width:100px;border-radius:4px;">`
        : "";
    marker.bindPopup(`<strong>${report.issue_type}</strong><p>${report.description}</p>${imageHtml}`);
}

function addReportListItem(report) {
    const list = document.getElementById("reports-list");
    if (!list) return;

    const li = document.createElement("li");
    li.className = "report-card";
    li.innerHTML = `
        <span class="report-id">#${report.id}</span>
        ${report.image_url ? `<img src="${report.image_url}" alt="${report.issue_type}">` : ""}
        <div class="report-card-body">
            <h3>${ISSUE_TYPE_ICONS[report.issue_type] || ""} ${report.issue_type}</h3>
            <h5>${report.description}</h5>
            <br>
            <p>${report.address}</p>
        </div>
    `;
    list.prepend(li);
}


//7. FORM SUBMISSION

function showFormStatus(message, type) {
    const statusEl = document.getElementById("form-status");
    if (!statusEl) return;
    statusEl.textContent = message;
    statusEl.className = "form-status" + (type ? ` ${type}` : "");
}

async function handleReportSubmit(event) {
    event.preventDefault();

    if (!supabaseClient) {
        showFormStatus("Supabase isn't configured yet - add your URL and anon key at the top of script.js.", "error");
        return;
    }

    const issueTypeInput = document.querySelector('input[name="issue-type"]:checked');
    const description = document.getElementById("description").value.trim();
    const latitude = document.getElementById("latitude").value;
    const longitude = document.getElementById("longitude").value;
    const address = document.getElementById("address").value;
    const imageFile = document.getElementById("image").files[0];

    if (!issueTypeInput || !description || !latitude || !longitude) {
        showFormStatus("Please select an issue type, add a description, and set a location.", "error");
        return;
    }


    showFormStatus("Submitting...", "");

    // Upload the photo first (if provided) so we have a URL to store
    // alongside the report row.
    let imageUrl = null;
    if (imageFile) {
        const fileName = `${Date.now()}-${imageFile.name}`; // unique so uploads never collide
        const { error: uploadError } = await supabaseClient.storage
            .from("report-images")
            .upload(fileName, imageFile);

        if (uploadError) {
            showFormStatus(`Image upload failed: ${uploadError.message}`, "error");
            return;
        }

        const { data: publicUrlData } = supabaseClient.storage
            .from("report-images")
            .getPublicUrl(fileName);
        imageUrl = publicUrlData.publicUrl;
    }

    const { data: inserted, error: insertError } = await supabaseClient
        .from("reports")
        .insert({
            issue_type: issueTypeInput.value,
            description,
            image_url: imageUrl,
            latitude: parseFloat(latitude),
            longitude: parseFloat(longitude),
            address
        })
        .select()
        .single();

    if (insertError) {
        showFormStatus(`Submission failed: ${insertError.message}`, "error");
        return;
    }

    showFormStatus("Report submitted - thank you!", "success");
    addReportMarker(inserted);
    addReportListItem(inserted);
    event.target.reset();
    if (selectedMarker) {
        map.removeLayer(selectedMarker);
        selectedMarker = null;
    }
}


//8. INIT
document.addEventListener("DOMContentLoaded", () => {
    highlightActiveNavLink();
    event.preventDefault();
    // Everything below only applies to index.html (the Report page) -
    // guarded so mission.html/about.html don't error looking for elements
    // that don't exist on those pages.
    const reportForm = document.getElementById("report-form");
    if (reportForm) {
        initMap();
        loadReports();
        reportForm.addEventListener("submit", handleReportSubmit);
        document.getElementById("use-location-btn").addEventListener("click", handleUseLocation);
        document.getElementById("find-address-btn").addEventListener("click", handleFindAddress);
    }
});