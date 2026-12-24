// Licensed photography served from the Pexels CDN (free to use under the
// Pexels licence) and OpenStax (CC BY 4.0). See assets/photos/ATTRIBUTION.md.
const pexels = (id) =>
  `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=1200`

export const PHOTOS = {
  heroLibrary: pexels(9572552),
  lectureHall: pexels(8197534),
  studyDesk: pexels(5905708),
  teacherRecording: pexels(6326383),
  physics: pexels(714699),
  maths: pexels(6238050),
  chemistry: pexels(8540025),
  biology:
    'https://assets.openstax.org/oscms-prodcms/media/original_images/biology_lab_student.jpg',
  webDev: pexels(1181271),
  dsa: pexels(1181311),
  python: pexels(6424590),
}
export const COURSE_PHOTOS = {
  physics: PHOTOS.physics,
  math: PHOTOS.maths,
  chem: PHOTOS.chemistry,
  bio: PHOTOS.biology,
  web: PHOTOS.webDev,
  dsa: PHOTOS.dsa,
  python: PHOTOS.python,
}
