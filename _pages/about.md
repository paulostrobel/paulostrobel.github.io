---
layout: about
title: About
permalink: /
subtitle: CFD Engineer | PhD in Aerospace Engineering

hero:
  image: assets/img/prof_pic_square.jpg
  image_alt: Paulo Strobel in front of a jet engine fan
  intro: I am a Mechanical Engineer with a PhD from Cranfield University and over 10 years of experience in CFD. I am open to consulting projects and research collaborations.

expertise: # filter tags above the projects; each project lists its own under "expertise"
  - Computational Fluid Dynamics
  - Data Center Thermal Optimization
  - HVAC Systems Analysis
  - Multiphysics Simulations
  - Thermal Management
  - Rotor Aerodynamics
  - Aerodynamic Optimization
  - Software Development

selected_papers: false # includes a list of papers marked as "selected={true}"
social: true # includes social icons next to the hero buttons

announcements:
  enabled: false # includes a list of news items
  scrollable: true # adds a vertical scroll bar if there are more than 3 news items
  limit: 5 # leave blank to include all the news in the `_news` folder

latest_posts:
  enabled: false
  scrollable: true # adds a vertical scroll bar if there are more than 3 new posts items
  limit: 3 # leave blank to include all the blog posts
---

<section id="projects" class="page-section">

<h2 class="section-heading"><a href="/projects/">Projects</a></h2>

{% include project_filter.liquid limit=6 %}

<p class="section-more">
  <a href="/projects/" class="btn btn-sm btn-outline-primary">View All Projects →</a>
</p>

</section>

<section id="videos" class="page-section">

<h2 class="section-heading"><a href="/videos/">Videos</a></h2>

<div class="videos">
  {% include youtube_embed.liquid id="OG7r4naGCDA" %}
  {% include youtube_embed.liquid id="iveLvvddVOw" %}
  {% include youtube_embed.liquid id="nDr7F6_Cw-o" %}
  {% include youtube_embed.liquid id="q3In_bPAPbM" %}
</div>

</section>

<section id="publications" class="page-section">

<h2 class="section-heading"><a href="/publications/">Publications</a></h2>

<p class="section-intro">Recent peer-reviewed work. See the full list for all publications since 2015.</p>

<div class="publications">
{% bibliography --query @*[year>=2022] %}
</div>

<p class="section-more">
  <a href="/publications/" class="btn btn-sm btn-outline-primary">View All Publications →</a>
</p>

</section>

<section id="cv" class="page-section">

<h2 class="section-heading"><a href="/cv/">CV</a></h2>

<p>View my complete curriculum vitae including education, experience, skills, and achievements.</p>

<p class="section-more">
  <a href="/cv/" class="btn btn-sm btn-outline-primary">View Full CV →</a>
</p>

</section>

<section id="repositories" class="page-section">

<h2 class="section-heading"><a href="/repositories/">Repositories</a></h2>

{% if site.data.repositories.github_repos %}

<ul class="repo-list">
  {% for repo in site.data.repositories.github_repos limit:6 %}
    {% include repository/repo_list.liquid repository=repo %}
  {% endfor %}
</ul>
{% endif %}

<p class="section-more">
  <a href="/repositories/" class="btn btn-sm btn-outline-primary">View All Repositories →</a>
</p>

</section>

<section id="hobbies" class="page-section">

<h2 class="section-heading"><a href="/hobbies/">Hobbies</a></h2>

<h3>Birdhouse Nesting Videos</h3>
<p>A collection of videos documenting the nesting behavior of birds in my backyard birdhouse.</p>

{% include youtube_embed.liquid id="videoseries?list=PLBL_mK5a7wzBTb_kVSYGNeioI1oT9g4l7" %}

<p class="section-more">
  <a href="/hobbies/" class="btn btn-sm btn-outline-primary">View More Hobbies →</a>
</p>

</section>
