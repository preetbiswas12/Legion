// vendor/om.js — huashu-motion OM object
// Provides the OM global object used in index.html compositions.
// This is a minimal stub; the full implementation lives in the huashu-motion package.

(function() {
  'use strict';

  // OM.vars — return composition variables
  window.OM = window.OM || {};

  OM.vars = function() {
    return {
      endHold: 3,
      signature: true
    };
  };

  // OM.sfx — play a sound effect at a given time
  OM.sfx = function(name, at, options) {
    // In a real composition, this would trigger a sound effect
    // at the specified time offset
    console.log(`SFX: ${name} at ${at}s`, options || {});
    return at;
  };

  // OM.music — declare music parameters
  OM.music = function(params) {
    // In a real composition, this declares the music source
    // and the OM.sound tool will generate the soundtrack
    console.log('Music declared:', params);
    return params;
  };

  // OM.beat — get beat at index n (for fixed bpm)
  OM.beat = function(n, bpm) {
    bpm = bpm || 124;
    return (n * 60 / bpm);
  };

  // OM.downbeat — get downbeat at bar n (bar line)
  OM.downbeat = function(n) {
    // In a real composition, this follows the track's beat map
    return n * 4 * 60 / 124; // 4 beats per bar at 124 BPM
  };

  // OM.drop — get the track's drop point
  OM.drop = function(at) {
    return at;
  };

  // OM.camera — create a camera controller
  OM.camera = function(selector) {
    const elements = document.querySelectorAll(selector);
    return {
      to: function(timeline, at, vars) {
        // Camera move implementation
        console.log(`Camera move at ${at}s:`, vars);
      }
    };
  };

  // OM.region — register a region on canvas/WebGL
  OM.region = function(id, callback, label) {
    // Register a region for hit testing
    console.log(`Region registered: ${id}`, { callback, label });
  };

  // OM.random — seeded randomness
  OM.random = function(seed) {
    // Deterministic random function
    // Simple xorshift based on seed
    let x = Number(seed) || 123456789;
    return function() {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      return (x >>> 0) / 4294967296;
    };
  };

  // OM.spring — spring ease function
  OM.spring = function(tension) {
    tension = tension || 0.1;
    return function(t) {
      // Closed-form spring, a pure function of time
      // For small tension values, provides responsive physical motion
      const b = tension * 0.1;
      const c = 1 - b;
      return c * t + b * Math.sin(t * Math.PI);
    };
  };

  // OM.vars — already defined above, but also as a data attribute helper
  OM.varsFromHTML = function() {
    const html = document.documentElement;
    const varsAttr = html.getAttribute('data-composition-variables');
    if (!varsAttr) return {};
    try {
      return JSON.parse(varsAttr);
    } catch (e) {
      return {};
    }
  };

  // Initialize from HTML data attributes on first call
  var initialVars = OM.varsFromHTML();
  if (Object.keys(initialVars).length > 0) {
    // Apply any variables from HTML
    for (const [key, value] of Object.entries(initialVars)) {
      window.OM_vars = window.OM_vars || {};
      window.OM_vars[key] = value;
    }
  }

  // Expose OM.vars as a getter that merges HTML vars with defaults
  const originalVars = OM.vars;
  OM.vars = function() {
    const htmlVars = OM.varsFromHTML();
    const defaults = originalVars();
    // Merge: HTML vars override defaults
    return { ...defaults, ...htmlVars };
  };

})();