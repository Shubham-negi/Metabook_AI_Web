// The home page: one card for each project in projects.json, in the same order.
const grid = document.querySelector("#project-grid");
const template = document.querySelector("#card-template");
const message = document.querySelector("#home-message");

const createCard = ({ id, title, description, cover }) => {
  const card = template.content.cloneNode(true);
  const folder = `./projects/${encodeURIComponent(id)}/`;

  // Keep test switches such as ?quality=mobile, which some builds read from the page address.
  card.querySelector(".project-card").href = folder + location.search;
  card.querySelector("h2").textContent = title;
  card.querySelector("p").textContent = description || "";
  card.querySelector(".project-initials").textContent = title
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join("");

  // Without a picture, or if it fails to load, the card shows the project's initials.
  if (cover) {
    const image = document.createElement("img");
    image.alt = "";
    image.addEventListener("error", () => image.remove());
    image.src = folder + encodeURIComponent(cover);
    card.querySelector(".project-cover").append(image);
  }

  return card;
};

const showProjects = async () => {
  try {
    const response = await fetch("./projects.json", { cache: "no-store" });
    if (!response.ok) {
      throw new Error("projects.json is missing.");
    }

    const projects = await response.json();
    grid.append(...projects.map(createCard));
    message.textContent = projects.length ? "" : "No projects yet.";
  } catch (error) {
    console.error(error);
    message.textContent = "The project list couldn't be loaded. Reload the page to try again.";
  }
};

showProjects();
