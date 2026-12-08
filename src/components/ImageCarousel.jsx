import { Carousel } from 'react-responsive-carousel';
import 'react-responsive-carousel/lib/styles/carousel.min.css';

const slides = [
  'showcase2',
  'showcase4',
  'showcase8',
  'showcase10',
  'garagedoor21',
  'garagedoor22',
  'garagedoor23',
  'garagedoor24',
  'garagedoor25',
  'garagedoor26',
  'garagedoor27',
  'garagedoor28',
  'garagedoor29',
  'garagedoor30',
  'garagedoor31',
  'garagedoor32',
  'garagedoor33',
];

const photoDirectory = `${import.meta.env.BASE_URL}carousel_photos/`;

function ImageCarousel() {
  return (
    <div className="relative">
      <Carousel
        showArrows={true}
        showThumbs={false}
        showStatus={false}
        showIndicators={false}
        infiniteLoop={true}
        autoPlay={false}
        interval={5000}
        stopOnHover={true}
        swipeable={true}
        emulateTouch={true}
        dynamicHeight={false}
        className="h-96"
        renderArrowPrev={(onClickHandler, hasPrev, label) =>
          hasPrev && (
            <button
              type="button"
              onClick={onClickHandler}
              title={label}
              className="absolute left-4 top-1/2 transform -translate-y-1/2 z-10 bg-black bg-opacity-50 hover:bg-opacity-75 text-white p-2 rounded-full transition-all duration-200"
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </button>
          )
        }
        renderArrowNext={(onClickHandler, hasNext, label) =>
          hasNext && (
            <button
              type="button"
              onClick={onClickHandler}
              title={label}
              className="absolute right-4 top-1/2 transform -translate-y-1/2 z-10 bg-black bg-opacity-50 hover:bg-opacity-75 text-white p-2 rounded-full transition-all duration-200"
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </button>
          )
        }
      >
        {slides.map((photo) => (
          <div key={photo} className="h-96 relative">
            <picture>
              <source media="(max-width: 639px)" srcSet={`${photoDirectory}${photo}m.webp`} />
              <img
                src={`${photoDirectory}${photo}d.webp`}
                alt=""
                className="w-full h-full object-cover"
              />
            </picture>
          </div>
        ))}
      </Carousel>
      
      {slides.length > 1 && (
        <div className="absolute top-4 left-1/2 transform -translate-x-1/2 bg-black bg-opacity-50 text-white px-3 py-1 rounded-full text-sm">
          {slides.length} Photos
        </div>
      )}
    </div>
  );
}

export default ImageCarousel;
