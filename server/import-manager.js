import path from 'path';
import fs from 'fs/promises';
import { randomUUID } from 'crypto';
import AdmZip from 'adm-zip';
import { parseJiraXmlFile } from './jira-parser.js';

export class ImportManager {
  constructor({ uploadRoot }) {
    this.uploadRoot = uploadRoot;
    this.jobs = new Map();
    this.latestJobId = null;
  }

  async queueImport({ filePath, originalName, size, mimeType }) {
    const id = randomUUID();
    const now = new Date().toISOString();

    const job = {
      id,
      fileName: originalName,
      size,
      mimeType,
      filePath,
      status: 'queued',
      progress: 0,
      createdAt: now,
      updatedAt: now,
      startedAt: null,
      completedAt: null,
      stats: null,
      meta: null,
      warnings: [],
      error: null,
      _dataset: null
    };

    this.jobs.set(id, job);
    this.latestJobId = id;
    this.#processJob(job).catch(() => {
      // Errors handled inside #processJob and reflected in job state.
    });

    return this.serializeJob(job);
  }

  getJob(jobId) {
    return this.jobs.get(jobId);
  }

  getLatestCompletedJobId() {
    const jobs = Array.from(this.jobs.values())
      .filter(job => job.status === 'completed')
      .sort((a, b) => new Date(b.completedAt ?? 0) - new Date(a.completedAt ?? 0));
    return jobs.length ? jobs[0].id : null;
  }

  getStats(jobId) {
    const job = this.jobs.get(jobId);
    if (!job || job.status !== 'completed') {
      return null;
    }

    return {
      jobId: job.id,
      status: job.status,
      stats: job.stats,
      warnings: job.warnings,
      meta: job.meta,
      updatedAt: job.updatedAt,
      createdAt: job.createdAt,
      completedAt: job.completedAt
    };
  }

  search(jobId, { q = '', type = '', projectKey = '', status = '', limit = 20 } = {}) {
    const job = this.jobs.get(jobId);
    if (!job || job.status !== 'completed' || !job._dataset) {
      return null;
    }

    const dataset = job._dataset;
    const normalizedQuery = q.trim().toLowerCase();
    const normalizedProjectKey = projectKey.trim().toLowerCase();
    const normalizedStatus = status.trim().toLowerCase();
    const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.min(limit, 100) : 20;

    const typeMap = {
      issues: 'issues',
      issue: 'issues',
      projects: 'projects',
      project: 'projects',
      users: 'users',
      user: 'users',
      customfields: 'customFields',
      customfield: 'customFields',
      fields: 'customFields',
      field: 'customFields'
    };

    const resolvedType = typeMap[type.toLowerCase()] ?? 'issues';
    const source = dataset[resolvedType] ?? [];

    const results = [];
    let matchedCount = 0;

    const matchesQuery = (textList = []) => {
      if (!normalizedQuery) {
        return true;
      }
      return textList.some(text => text && text.toString().toLowerCase().includes(normalizedQuery));
    };

    for (const item of source) {
      let include = true;

      if (resolvedType === 'issues') {
        if (normalizedProjectKey && (item.projectKey ?? '').toLowerCase() !== normalizedProjectKey) {
          include = false;
        }
        if (include && normalizedStatus && (item.status ?? '').toLowerCase() !== normalizedStatus) {
          include = false;
        }
        if (include) {
          include = matchesQuery([
            item.key,
            item.summary,
            item.description,
            item.issueType,
            item.status,
            item.assignee,
            item.reporter
          ]);
        }
      } else if (resolvedType === 'projects') {
        include = matchesQuery([
          item.key,
          item.name,
          item.description,
          item.lead
        ]);
      } else if (resolvedType === 'users') {
        include = matchesQuery([
          item.username,
          item.displayName,
          item.email
        ]);
      } else if (resolvedType === 'customFields') {
        include = matchesQuery([
          item.id,
          item.name,
          item.description,
          ...(item.options ?? []).map(opt => opt.value)
        ]);
      }

      if (!include) {
        continue;
      }

      matchedCount += 1;
      if (results.length >= safeLimit) {
        continue;
      }

      const sanitized = (() => {
        switch (resolvedType) {
          case 'issues':
            return {
              id: item.id,
              key: item.key,
              summary: item.summary,
              status: item.status,
              issueType: item.issueType,
              projectKey: item.projectKey,
              assignee: item.assignee,
              reporter: item.reporter,
              updated: item.updated,
              created: item.created,
              snippet: item.description?.slice(0, 160) ?? ''
            };
          case 'projects':
            return {
              id: item.id,
              key: item.key,
              name: item.name,
              lead: item.lead,
              description: item.description?.slice(0, 200) ?? '',
              componentCount: item.components?.length ?? 0,
              versionCount: item.versions?.length ?? 0
            };
          case 'users':
            return {
              id: item.id,
              username: item.username,
              displayName: item.displayName,
              email: item.email,
              active: item.active
            };
          case 'customFields':
            return {
              id: item.id,
              name: item.name,
              type: item.type,
              description: item.description?.slice(0, 200) ?? '',
              optionCount: item.options?.length ?? 0
            };
          default:
            return item;
        }
      })();

      results.push(sanitized);
    }

    return {
      jobId: job.id,
      type: resolvedType,
      total: matchedCount,
      limit: safeLimit,
      returned: results.length,
      query: normalizedQuery ? q.trim() : '',
      filters: {
        projectKey: projectKey || '',
        status: status || ''
      },
      results
    };
  }

  serializeJob(job) {
    if (!job) {
      return null;
    }

    const {
      _dataset,
      filePath,
      ...rest
    } = job;

    return rest;
  }

  reset() {
    this.jobs.clear();
    this.latestJobId = null;
  }

  async #processJob(job) {
    job.status = 'processing';
    job.startedAt = new Date().toISOString();
    job.updatedAt = job.startedAt;
    job.progress = 5;

    const cleanupTasks = [];
    const overallStart = Date.now();

    try {
      const { sourcePath, cleanup } = await this.#prepareSource(job, job.filePath);
      if (cleanup) {
        cleanupTasks.push(cleanup);
      }

      const { stats, dataset, warnings, meta } = await parseJiraXmlFile(sourcePath, {
        onProgress: ratio => {
          const scale = Math.max(0, Math.min(1, ratio));
          job.progress = Math.max(job.progress, Math.min(95, Math.round(5 + scale * 90)));
          job.updatedAt = new Date().toISOString();
        }
      });

      job.stats = stats;
      job.warnings = warnings;
      job.meta = {
        ...meta,
        fileName: job.fileName,
        mimeType: job.mimeType,
        size: job.size,
        parseDurationMs: Date.now() - overallStart
      };
      job._dataset = dataset;

      job.progress = 100;
      job.status = 'completed';
      job.completedAt = new Date().toISOString();
      job.updatedAt = job.completedAt;
    } catch (error) {
      job.status = 'failed';
      job.error = error.message ?? String(error);
      job.updatedAt = new Date().toISOString();
    } finally {
      await fs.unlink(job.filePath).catch(() => {});
      for (const cleanup of cleanupTasks) {
        await cleanup().catch(() => {});
      }
    }
  }

  async #prepareSource(job, filePath) {
    const ext = path.extname(job.fileName ?? '').toLowerCase();

    if (ext === '.zip') {
      const zip = new AdmZip(filePath);
      const entries = zip.getEntries();
      if (!entries.length) {
        throw new Error('Zip archive is empty.');
      }

      const preferred = entries.find(entry => entry.entryName.toLowerCase().endsWith('entities.xml'));
      const fallback = entries.find(entry => entry.entryName.toLowerCase().endsWith('.xml'));
      const xmlEntry = preferred ?? fallback;

      if (!xmlEntry) {
        throw new Error('No XML file found in Jira backup archive.');
      }

      const extractedPath = path.join(this.uploadRoot, `${job.id}-entities.xml`);
      await fs.writeFile(extractedPath, xmlEntry.getData());

      return {
        sourcePath: extractedPath,
        cleanup: () => fs.unlink(extractedPath).catch(() => {})
      };
    }

    return {
      sourcePath: filePath,
      cleanup: null
    };
  }
}
