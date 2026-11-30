export function mountHolidayScreens(document) {
  const template = document.querySelector('#holiday-screen-header');
  for (const screen of document.querySelectorAll('.holiday-card')) {
    screen.prepend(template.content.firstElementChild.cloneNode(true));
  }
}
