import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Navbar from './Navbar';
import Footer from './Footer';
import { Helmet } from 'react-helmet-async';
import { Turnstile } from '@marsidev/react-turnstile';
import { readQuoteSubmission, uncertainQuoteDelivery } from './quoteResponse';
import QuoteSuccess from './QuoteSuccess';

const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY;
const turnstileOptions = {
  action: 'quote_request',
  appearance: 'interaction-only',
  theme: 'dark',
  size: 'compact',
  responseField: false,
  refreshExpired: 'manual',
  refreshTimeout: 'manual',
  retry: 'never'
};

const emptyForm = {
  fullName: '',
  phoneNumber: '',
  emailAddress: '',
  serviceAddress: '',
  doorWidth: '',
  doorHeight: '',
  doorColor: '',
  insulationRating: '',
  windows: '',
  constructionType: '',
  operator: '',
  additionalInfo: '',
  website: '',
  company: ''
};

function Contact() {
  // Slideshow images with responsive options
  const slideshowImages = [
    '/garagedoor2.webp',
    '/garagedoor3.webp',
    {
      desktop: '/friendphotodrift.webp',
      mobile: '/friendphotodriftm.webp'
    },
    '/garagedoor4.webp',
    '/garagedoor5.webp',
  ];
  const [currentSlide, setCurrentSlide] = React.useState(0);

  React.useEffect(() => {
    const interval = setInterval(() => {
      setCurrentSlide((prev) => (prev + 1) % slideshowImages.length);
    }, 5000); // 5 seconds per slide
    return () => clearInterval(interval);
  }, [slideshowImages.length]);

  const [formData, setFormData] = useState(emptyForm);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [quoteReference, setQuoteReference] = useState(null);
  const [submitError, setSubmitError] = useState(null);
  const [token, setToken] = useState(null);
  const [verificationError, setVerificationError] = useState(false);
  const [widgetVersion, setWidgetVersion] = useState(0);
  const [requestId, setRequestId] = useState(() => globalThis.crypto?.randomUUID?.());
  const widget = useRef(null);
  const submitting = useRef(false);
  const attempted = useRef(false);
  const formHeading = useRef(null);
  const focusNewForm = useRef(false);

  React.useEffect(() => {
    if (!quoteReference && focusNewForm.current) {
      focusNewForm.current = false;
      formHeading.current?.focus();
    }
  }, [quoteReference]);

  const startNewRequest = () => {
    attempted.current = false;
    setToken(null);
    setVerificationError(false);
    setRequestId(crypto.randomUUID());
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    if (attempted.current) startNewRequest();
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const resetVerification = () => {
    setToken(null);
    setVerificationError(false);
    widget.current?.reset();
  };

  const failVerification = () => {
    setToken(null);
    setVerificationError(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting.current || !token || token.requestId !== requestId) return;
    
    submitting.current = true;
    attempted.current = true;
    setIsSubmitting(true);
    setSubmitError(null);

    let completed = false;
    try {
      const response = await fetch('/.netlify/functions/submit-quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData,
          turnstileToken: token.value,
          requestId
        }),
        signal: AbortSignal.timeout(22000)
      });
      const result = await readQuoteSubmission(response, requestId);
      if (result.error) {
        setSubmitError(result.error);
      } else {
        completed = true;
        setToken(null);
        setFormData(emptyForm);
        setQuoteReference(result.quoteReference);
      }
    } catch {
      setSubmitError(uncertainQuoteDelivery(requestId));
    } finally {
      if (!completed) resetVerification();
      submitting.current = false;
      setIsSubmitting(false);
    }
  };

  const handleNewQuote = () => {
    focusNewForm.current = true;
    startNewRequest();
    setFormData(emptyForm);
    setSubmitError(null);
    setWidgetVersion(0);
    setQuoteReference(null);
  };

  return (
    <>
      <Helmet>
        <title>Contact Driftless Garage Doors | Schedule Service in La Crosse, Trempealeau, Winona & Surrounding Areas</title>
        <meta name="description" content="Get in touch with Driftless Garage Doors for expert garage door services in La Crosse, Trempealeau, Winona, Holmen, Onalaska, West Salem, Galesville, Centerville, Sparta, Tomah, Arcadia, La Crescent, Melrose, Mindoro and surrounding areas. Request a free quote or schedule service today!" />
        <meta name="keywords" content="contact garage door company, garage door quote, schedule garage door service, La Crosse garage door contact, Trempealeau garage door quote, Winona garage door service, free garage door estimate" />
        <meta name="author" content="Driftless Garage Doors" />
        <meta name="robots" content="index, follow" />
        <link rel="canonical" href="https://driftlessgaragedoors.com/contact" />
        
        {/* Open Graph / Facebook */}
        <meta property="og:type" content="website" />
        <meta property="og:url" content="https://driftlessgaragedoors.com/contact" />
        <meta property="og:title" content="Contact Driftless Garage Doors | Schedule Service in La Crosse, Trempealeau, Winona & Surrounding Areas" />
        <meta property="og:description" content="Get in touch with Driftless Garage Doors for expert garage door services in La Crosse, Trempealeau, Winona, Holmen, Onalaska, West Salem, Galesville, Centerville, Sparta, Tomah, Arcadia, La Crescent, Melrose, Mindoro and surrounding areas. Request a free quote or schedule service today!" />
        <meta property="og:image" content="https://driftlessgaragedoors.com/garagedoor2.webp" />
        
        {/* Twitter */}
        <meta property="twitter:card" content="summary_large_image" />
        <meta property="twitter:url" content="https://driftlessgaragedoors.com/contact" />
        <meta property="twitter:title" content="Contact Driftless Garage Doors | Schedule Service in La Crosse, Trempealeau, Winona & Surrounding Areas" />
        <meta property="twitter:description" content="Get in touch with Driftless Garage Doors for expert garage door services in La Crosse, Trempealeau, Winona, Holmen, Onalaska, West Salem, Galesville, Centerville, Sparta, Tomah, Arcadia, La Crescent, Melrose, Mindoro and surrounding areas. Request a free quote or schedule service today!" />
        <meta property="twitter:image" content="https://driftlessgaragedoors.com/garagedoor2.webp" />
        
        <script type="application/ld+json">
          {JSON.stringify({
            "@context": "https://schema.org",
            "@type": "ContactPage",
            "name": "Contact Driftless Garage Doors",
            "description": "Contact page for Driftless Garage Doors garage door services",
            "mainEntity": {
              "@type": "LocalBusiness",
              "name": "Driftless Garage Doors",
              "telephone": "+1-608-790-3890",
              "email": "driftlessgaragedoors@gmail.com",
              "url": "https://driftlessgaragedoors.com",
              "address": {
                "@type": "PostalAddress",
                "addressRegion": "WI",
                "addressCountry": "US"
              },
              "geo": {
                "@type": "GeoCoordinates",
                "latitude": "43.8014",
                "longitude": "-91.2396"
              },
              "openingHours": "Mo-Fr 08:00-18:00,Sa 09:00-15:00",
              "priceRange": "$$",
              "paymentAccepted": ["Cash", "Check", "Credit Card"],
              "currenciesAccepted": "USD",
              "areaServed": [
                {
                  "@type": "City",
                  "name": "La Crosse",
                  "sameAs": "https://en.wikipedia.org/wiki/La_Crosse,_Wisconsin"
                },
                {
                  "@type": "City",
                  "name": "Trempealeau",
                  "sameAs": "https://en.wikipedia.org/wiki/Trempealeau,_Wisconsin"
                },
                {
                  "@type": "City",
                  "name": "Winona",
                  "sameAs": "https://en.wikipedia.org/wiki/Winona,_Minnesota"
                },
                {
                  "@type": "City", 
                  "name": "Holmen",
                  "sameAs": "https://en.wikipedia.org/wiki/Holmen,_Wisconsin"
                },
                {
                  "@type": "City",
                  "name": "Onalaska",
                  "sameAs": "https://en.wikipedia.org/wiki/Onalaska,_Wisconsin"
                },
                {
                  "@type": "City",
                  "name": "West Salem",
                  "sameAs": "https://en.wikipedia.org/wiki/West_Salem,_Wisconsin"
                },
                {
                  "@type": "City",
                  "name": "Galesville",
                  "sameAs": "https://en.wikipedia.org/wiki/Galesville,_Wisconsin"
                },
                {
                  "@type": "City",
                  "name": "Centerville",
                  "sameAs": "https://en.wikipedia.org/wiki/Centerville,_Wisconsin"
                },
                {
                  "@type": "City",
                  "name": "Sparta",
                  "sameAs": "https://en.wikipedia.org/wiki/Sparta,_Wisconsin"
                },
                {
                  "@type": "City",
                  "name": "Tomah",
                  "sameAs": "https://en.wikipedia.org/wiki/Tomah,_Wisconsin"
                },
                {
                  "@type": "City",
                  "name": "Arcadia",
                  "sameAs": "https://en.wikipedia.org/wiki/Arcadia,_Wisconsin"
                },
                {
                  "@type": "City",
                  "name": "La Crescent",
                  "sameAs": "https://en.wikipedia.org/wiki/La_Crescent,_Minnesota"
                },
                {
                  "@type": "City",
                  "name": "Melrose",
                  "sameAs": "https://en.wikipedia.org/wiki/Melrose,_Wisconsin"
                },
                {
                  "@type": "City",
                  "name": "Mindoro",
                  "sameAs": "https://en.wikipedia.org/wiki/Mindoro,_Wisconsin"
                }
              ],
              "serviceType": [
                "Garage Door Installation",
                "Garage Door Repair",
                "Spring Replacement",
                "Operator Installation",
                "Emergency Garage Door Repair"
              ],
              "sameAs": [
                "https://www.facebook.com/DriftlessGarageDoors/",
                "https://www.instagram.com/driftlessgaragedoors"
              ]
            },
            "potentialAction": {
              "@type": "ContactAction",
              "target": {
                "@type": "EntryPoint",
                "urlTemplate": "https://driftlessgaragedoors.com/contact",
                "inLanguage": "en-US"
              },
              "result": {
                "@type": "ContactPage"
              }
            }
          })}
        </script>
      </Helmet>
      <Navbar />

      {/* Full-bleed Hero Slideshow */}
      <section className="w-full h-56 md:h-64 relative overflow-hidden">
        {slideshowImages.map((img, idx) => {
          const isResponsive = typeof img === 'object';
          const imageUrl = isResponsive ? img.desktop : img;
          
          return (
            <div
              key={isResponsive ? img.desktop : img}
              className={`absolute inset-0 w-full h-full bg-center bg-cover transition-opacity duration-1000 ${idx === currentSlide ? 'opacity-100 z-10' : 'opacity-0 z-0'}`}
              style={{ backgroundImage: `url(${imageUrl})` }}
              aria-hidden={idx !== currentSlide}
            >
              {isResponsive && (
                <picture className="w-full h-full">
                  <source media="(max-width: 639px)" srcSet={img.mobile} />
                  <img 
                    src={img.desktop} 
                    alt="" 
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                </picture>
              )}
            </div>
          );
        })}
        {/* Logo overlay - hidden for friend photo slide */}
        <div className={`absolute inset-0 flex items-bottom justify-center md:items-center md:justify-center items-end justify-center pointer-events-none z-20 transition-opacity duration-1000 ${currentSlide === 2 ? 'opacity-0' : 'opacity-100'}`}>
          <img
            src="/slidelogodrift1.png"
            alt="Driftless Garage Doors Logo"
            className="max-h-12 md:max-h-24 w-auto drop-shadow-xl"
            style={{objectFit: 'contain'}}
          />
        </div>
      </section>

      {/* Contact Section - Full Width */}
      <section className="relative py-20 bg-gray-900">
        <div className="relative max-w-6xl mx-auto px-8">
          <div className="text-center mb-10">
            <h2 className="text-4xl font-bold mb-4">
              <span className="text-white">GET IN</span> <span className="text-red-500">TOUCH</span>
            </h2>
            <div className="w-24 h-1 bg-red-500 mx-auto mb-4"></div>
            <p className="text-xl text-gray-300 max-w-2xl mx-auto">
              Ready to get started? Contact us for a free consultation and quote on your project
            </p>
          </div>
          
          <div className="grid lg:grid-cols-3 gap-8">
            {/* Contact Info */}
            <div className="lg:col-span-1">
              <h3 className="text-2xl font-bold text-white mb-6">CONTACT INFO</h3>
              <div className="space-y-6">
                <div className="flex items-center">
                  <div className="w-12 h-12 bg-red-600 flex items-center justify-center mr-4">
                    <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                    </svg>
                  </div>
                  <div>
                    <div className="font-semibold text-white">Call or Text</div>
                    <div className="text-gray-400">+1 (608) 790-3890</div>
                  </div>
                </div>
                <div className="flex items-start">
                  <div className="w-12 h-12 bg-red-600 flex items-center justify-center mr-4 flex-shrink-0">
                    <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 4.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                    </svg>
                  </div>
                  <div className="flex-1">
                    <div className="font-semibold text-white">Email</div>
                    <div className="text-gray-400">driftlessgaragedoors@gmail.com</div>
                  </div>
                </div>
                <div className="flex items-start">
                  <div className="w-12 h-12 bg-red-600 flex items-center justify-center mr-4 flex-shrink-0">
                    <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                    </svg>
                  </div>
                  <div className="flex-1">
                    <div className="font-semibold text-white">Service Area</div>
                    <div className="text-gray-400">La Crosse, Trempealeau, Winona, and surrounding areas</div>
                  </div>
                </div>
              </div>
            </div>
            
            {/* Contact Form */}
            {quoteReference ? (
              <QuoteSuccess quoteReference={quoteReference} onNewQuote={handleNewQuote} />
            ) : <form
              onSubmit={handleSubmit}
              aria-busy={isSubmitting}
              aria-labelledby="quote-heading"
              className="lg:col-span-2 bg-black border border-gray-800 p-8 hover:border-red-500 transition-colors duration-300"
            >
              <h3 id="quote-heading" tabIndex={-1} ref={formHeading} className="text-2xl font-bold text-white mb-6">REQUEST A QUOTE</h3>

              <fieldset disabled={isSubmitting} className="min-w-0 space-y-8">
                {/* Honeypot fields - hidden from users but visible to bots */}
                <div style={{ display: 'none' }}>
                  <input 
                    type="text" 
                    name="website"
                    value={formData.website}
                    onChange={handleInputChange}
                    tabIndex="-1"
                    autoComplete="off"
                    aria-hidden="true"
                  />
                  <input 
                    type="text" 
                    name="company"
                    value={formData.company}
                    onChange={handleInputChange}
                    tabIndex="-1"
                    autoComplete="off"
                    aria-hidden="true"
                  />
                </div>

                {/* Customer Information Section */}
                <div>
                  <h4 className="text-lg font-semibold text-white mb-4 border-b border-gray-700 pb-2">CUSTOMER INFORMATION</h4>
                  <div className="grid md:grid-cols-2 gap-6">
                    <div>
                      <label htmlFor="quote-fullName" className="block text-sm font-medium text-gray-300 mb-2">Full Name *</label>
                      <input 
                        type="text" 
                        id="quote-fullName"
                        name="fullName"
                        maxLength={120}
                        value={formData.fullName}
                        onChange={handleInputChange}
                        required 
                        className="w-full px-4 py-3 bg-gray-700 border border-gray-600 text-white rounded-none focus:ring-2 focus:ring-red-500 focus:border-transparent" 
                        placeholder="e.g., John Smith" 
                      />
                    </div>
                    <div>
                      <label htmlFor="quote-phoneNumber" className="block text-sm font-medium text-gray-300 mb-2">Phone Number</label>
                      <input 
                        type="tel" 
                        id="quote-phoneNumber"
                        name="phoneNumber"
                        maxLength={40}
                        value={formData.phoneNumber}
                        onChange={handleInputChange}
                        className="w-full px-4 py-3 bg-gray-700 border border-gray-600 text-white rounded-none focus:ring-2 focus:ring-red-500 focus:border-transparent" 
                        placeholder="e.g., (555) 123-4567" 
                      />
                    </div>
                    <div>
                      <label htmlFor="quote-emailAddress" className="block text-sm font-medium text-gray-300 mb-2">Email Address *</label>
                      <input 
                        type="email" 
                        id="quote-emailAddress"
                        name="emailAddress"
                        maxLength={254}
                        value={formData.emailAddress}
                        onChange={handleInputChange}
                        required 
                        className="w-full px-4 py-3 bg-gray-700 border border-gray-600 text-white rounded-none focus:ring-2 focus:ring-red-500 focus:border-transparent" 
                        placeholder="e.g., john.smith@email.com" 
                      />
                    </div>
                    <div>
                      <label htmlFor="quote-serviceAddress" className="block text-sm font-medium text-gray-300 mb-2">Service Address</label>
                      <input 
                        type="text" 
                        id="quote-serviceAddress"
                        name="serviceAddress"
                        maxLength={300}
                        value={formData.serviceAddress}
                        onChange={handleInputChange}
                        className="w-full px-4 py-3 bg-gray-700 border border-gray-600 text-white rounded-none focus:ring-2 focus:ring-red-500 focus:border-transparent" 
                        placeholder="e.g., 123 Main St, Viroqua, WI 54665" 
                      />
                    </div>
                  </div>
                </div>

                {/* Door Specifications Section */}
                <div>
                  <h4 className="text-lg font-semibold text-white mb-4 border-b border-gray-700 pb-2">DOOR SPECIFICATIONS</h4>
                  
                  {/* Door Size */}
                  <div className="grid md:grid-cols-2 gap-6 mb-6">
                    <div>
                      <label htmlFor="quote-doorWidth" className="block text-sm font-medium text-gray-300 mb-2">Door Width (feet) *</label>
                      <input 
                        type="number" 
                        step="0.1" min="0.1" max="100"
                        id="quote-doorWidth"
                        name="doorWidth"
                        value={formData.doorWidth}
                        onChange={handleInputChange}
                        required 
                        className="w-full px-4 py-3 bg-gray-700 border border-gray-600 text-white rounded-none focus:ring-2 focus:ring-red-500 focus:border-transparent" 
                        placeholder="e.g., 16.0" 
                      />
                    </div>
                    <div>
                      <label htmlFor="quote-doorHeight" className="block text-sm font-medium text-gray-300 mb-2">Door Height (feet) *</label>
                      <input 
                        type="number" 
                        step="0.1" min="0.1" max="100"
                        id="quote-doorHeight"
                        name="doorHeight"
                        value={formData.doorHeight}
                        onChange={handleInputChange}
                        required 
                        className="w-full px-4 py-3 bg-gray-700 border border-gray-600 text-white rounded-none focus:ring-2 focus:ring-red-500 focus:border-transparent" 
                        placeholder="e.g., 7.0" 
                      />
                    </div>
                  </div>

                  {/* Door Color */}
                  <div className="mb-6">
                    <label htmlFor="quote-doorColor" className="block text-sm font-medium text-gray-300 mb-2">Door Color *</label>
                    <select 
                      id="quote-doorColor"
                      name="doorColor"
                      value={formData.doorColor}
                      onChange={handleInputChange}
                      required 
                      className="w-full px-4 py-3 bg-gray-700 border border-gray-600 text-white rounded-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
                    >
                      <option value="">Select color type</option>
                      <option value="woodgrain">Woodgrain</option>
                      <option value="solid-color">Solid Color</option>
                    </select>
                  </div>

                  {/* Insulation Rating */}
                  <div className="mb-6">
                    <label htmlFor="quote-insulationRating" className="block text-sm font-medium text-gray-300 mb-2">Insulation Rating *</label>
                    <select 
                      id="quote-insulationRating"
                      name="insulationRating"
                      value={formData.insulationRating}
                      onChange={handleInputChange}
                      required 
                      className="w-full px-4 py-3 bg-gray-700 border border-gray-600 text-white rounded-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
                    >
                      <option value="">Select insulation rating</option>
                      <option value="no-insulation">No Insulation</option>
                      <option value="R-10">R-10</option>
                      <option value="R-13">R-13</option>
                      <option value="R-18">R-18</option>
                    </select>
                  </div>

                  {/* Windows */}
                  <div className="mb-6">
                    <label htmlFor="quote-windows" className="block text-sm font-medium text-gray-300 mb-2">Windows *</label>
                    <select 
                      id="quote-windows"
                      name="windows"
                      value={formData.windows}
                      onChange={handleInputChange}
                      required 
                      className="w-full px-4 py-3 bg-gray-700 border border-gray-600 text-white rounded-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
                    >
                      <option value="">Select window option</option>
                      <option value="no-windows">No Windows</option>
                      <option value="windows-top">Windows in Top</option>
                      <option value="windows-side">Windows Down the Side</option>
                    </select>
                  </div>

                  {/* Construction Type */}
                  <div className="mb-6">
                    <label htmlFor="quote-constructionType" className="block text-sm font-medium text-gray-300 mb-2">Construction Type *</label>
                    <select 
                      id="quote-constructionType"
                      name="constructionType"
                      value={formData.constructionType}
                      onChange={handleInputChange}
                      required 
                      className="w-full px-4 py-3 bg-gray-700 border border-gray-600 text-white rounded-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
                    >
                      <option value="">Select construction type</option>
                      <option value="new-construction">New Construction</option>
                      <option value="replacement">Replacement</option>
                    </select>
                  </div>

                  {/* Operator */}
                  <div className="mb-6">
                    <label htmlFor="quote-operator" className="block text-sm font-medium text-gray-300 mb-2">Operator *</label>
                    <select 
                      id="quote-operator"
                      name="operator"
                      value={formData.operator}
                      onChange={handleInputChange}
                      required 
                      className="w-full px-4 py-3 bg-gray-700 border border-gray-600 text-white rounded-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
                    >
                      <option value="">Select operator option</option>
                      <option value="new-operator">New Operator</option>
                      <option value="rehook-existing">Rehook Existing Operator</option>
                    </select>
                  </div>
                </div>

                {/* Additional Information */}
                <div>
                  <label htmlFor="quote-additionalInfo" className="block text-sm font-medium text-gray-300 mb-2">Additional Information</label>
                  <textarea 
                    rows="4" 
                    id="quote-additionalInfo"
                    name="additionalInfo"
                    maxLength={2000}
                    value={formData.additionalInfo}
                    onChange={handleInputChange}
                    className="w-full px-4 py-3 bg-gray-700 border border-gray-600 text-white rounded-none focus:ring-2 focus:ring-red-500 focus:border-transparent" 
                    placeholder="Any additional details about your project, special requirements, or questions..."
                  ></textarea>
                </div>

                <div>
                  {siteKey && requestId ? (
                    <Turnstile
                      key={`${requestId}-${widgetVersion}`}
                      ref={widget}
                      siteKey={siteKey}
                      options={{ ...turnstileOptions, cData: requestId }}
                      onSuccess={(value) => {
                        setToken({ value, requestId });
                        setVerificationError(false);
                      }}
                      onExpire={resetVerification}
                      onTimeout={failVerification}
                      onError={failVerification}
                      scriptOptions={{ onError: failVerification }}
                      onUnsupported={failVerification}
                    />
                  ) : (
                    <p role="status" className="text-red-200">Online verification is unavailable. Please contact us directly.</p>
                  )}
                  {siteKey && requestId && !token && !verificationError && (
                    <p role="status" className="text-sm text-gray-300">Waiting for security verification.</p>
                  )}
                  {verificationError && (
                    <p role="status" className="text-sm text-red-200">Security verification could not complete.</p>
                  )}
                  {siteKey && requestId && !token && (
                    <button
                      type="button"
                      className="mt-2 text-sm text-white underline"
                      onClick={() => {
                        setVerificationError(false);
                        setWidgetVersion(version => version + 1);
                      }}
                    >
                      Retry verification
                    </button>
                  )}
                </div>

                <div>
                  <button 
                    type="submit" 
                    disabled={isSubmitting || !token || token.requestId !== requestId}
                    className={`w-full py-4 rounded-none font-bold text-lg transition-colors duration-200 border-2 ${
                      isSubmitting || !token
                        ? 'bg-gray-600 border-gray-600 text-gray-400 cursor-not-allowed' 
                        : 'bg-red-600 hover:bg-red-700 text-white border-red-600 hover:border-red-700'
                    }`}
                  >
                    {isSubmitting ? 'SUBMITTING...' : 'REQUEST QUOTE'}
                  </button>
                </div>
              </fieldset>

              {submitError && (
                <div role="alert" className="mt-6 p-4 bg-red-900 border border-red-600 text-red-100 rounded">
                  {submitError}
                </div>
              )}
            </form>}
          </div>
        </div>
      </section>

      <Footer />
    </>
  );
}

export default Contact; 