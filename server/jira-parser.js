import { createReadStream } from 'fs';
import fs from 'fs/promises';
import sax from 'sax';

export async function parseJiraXmlFile(filePath, { onProgress } = {}) {
  const fileStat = await fs.stat(filePath);
  const totalBytes = fileStat.size || 1;

  const stats = {
    projects: 0,
    issues: 0,
    users: 0,
    customFields: 0
  };

  const dataset = {
    projects: [],
    issues: [],
    users: [],
    customFields: []
  };

  const warnings = [];
  const meta = {
    buildNumber: null,
    exportDate: null,
    sourcePath: filePath
  };

  const parser = sax.createStream(true, {
    trim: true,
    normalize: false,
    lowercase: true
  });

  let processedBytes = 0;
  let currentProject = null;
  let currentIssue = null;
  let currentCustomField = null;
  let textTarget = null;

  const progressHandler = typeof onProgress === 'function' ? onProgress : null;

  const readStream = createReadStream(filePath);

  return new Promise((resolve, reject) => {
    readStream.on('data', chunk => {
      processedBytes += chunk.length;
      if (progressHandler) {
        progressHandler(processedBytes / totalBytes);
      }
    });

    readStream.on('error', error => {
      parser.emit('error', error);
    });

    parser.on('error', error => {
      readStream.destroy();
      reject(error);
    });

    parser.on('opentag', node => {
      switch (node.name) {
        case 'jira-export':
          meta.buildNumber = node.attributes['build-number'] ?? null;
          meta.exportDate = node.attributes['exportdate'] ?? null;
          break;

        case 'project':
          currentProject = {
            id: node.attributes.id ?? null,
            key: node.attributes['project-key'] ?? node.attributes.key ?? null,
            name: node.attributes.name ?? '',
            lead: node.attributes.lead ?? null,
            url: node.attributes.url ?? null,
            description: '',
            components: [],
            versions: []
          };
          break;

        case 'component':
          if (currentProject) {
            currentProject.components.push({
              id: node.attributes.id ?? null,
              name: node.attributes.name ?? ''
            });
          }
          break;

        case 'version':
          if (currentProject) {
            currentProject.versions.push({
              id: node.attributes.id ?? null,
              name: node.attributes.name ?? '',
              released: node.attributes.released === 'true',
              archived: node.attributes.archived === 'true'
            });
          }
          break;

        case 'issue':
          currentIssue = {
            id: node.attributes.id ?? null,
            key: node.attributes.key ?? null,
            projectKey: node.attributes.project ?? node.attributes['project-key'] ?? null,
            summary: node.attributes.summary ?? '',
            status: node.attributes.status ?? '',
            issueType: node.attributes.issuetype ?? '',
            reporter: node.attributes.reporter ?? null,
            assignee: node.attributes.assignee ?? null,
            created: node.attributes.created ?? null,
            updated: node.attributes.updated ?? null,
            description: '',
            customFields: {}
          };
          break;

        case 'customfield':
          if (currentIssue) {
            // Custom field inside issue
            currentCustomField = {
              id: node.attributes.id ?? null,
              values: []
            };
          } else {
            // Global custom field definition
            currentCustomField = {
              id: node.attributes.id ?? null,
              name: node.attributes.name ?? '',
              type: node.attributes.customfieldtypekey ?? '',
              description: '',
              options: []
            };
          }
          break;

        case 'option':
          if (currentCustomField && !currentIssue) {
            currentCustomField.options.push({
              id: node.attributes.id ?? null,
              value: node.attributes.value ?? ''
            });
          }
          break;

        case 'customfieldvalue':
          if (currentCustomField && currentIssue) {
            currentCustomField.currentValueBuffer = '';
          }
          break;

        case 'user':
          dataset.users.push({
            id: node.attributes.id ?? null,
            username: node.attributes.username ?? '',
            displayName: node.attributes.fullname ?? '',
            email: node.attributes.email ?? '',
            active: node.attributes.active !== 'false'
          });
          stats.users += 1;
          break;

        case 'description':
          if (currentIssue) {
            textTarget = { object: currentIssue, field: 'description', buffer: '' };
          } else if (currentProject) {
            textTarget = { object: currentProject, field: 'description', buffer: '' };
          } else if (currentCustomField && !currentIssue) {
            textTarget = { object: currentCustomField, field: 'description', buffer: '' };
          }
          break;

        default:
          break;
      }
    });

    parser.on('text', text => {
      if (textTarget) {
        textTarget.buffer += text;
      }

      if (currentCustomField && currentCustomField.currentValueBuffer !== undefined) {
        currentCustomField.currentValueBuffer += text;
      }
    });

    parser.on('closetag', name => {
      switch (name) {
        case 'project':
          if (currentProject) {
            dataset.projects.push(currentProject);
            stats.projects += 1;
            currentProject = null;
          }
          break;

        case 'issue':
          if (currentIssue) {
            dataset.issues.push(currentIssue);
            stats.issues += 1;
            currentIssue = null;
          }
          break;

        case 'customfield':
          if (currentIssue && currentCustomField) {
            if (currentCustomField.currentValueBuffer !== undefined && currentCustomField.currentValueBuffer.trim()) {
              currentCustomField.values.push(currentCustomField.currentValueBuffer.trim());
            }
            delete currentCustomField.currentValueBuffer;
            if (currentCustomField.id) {
              currentIssue.customFields[currentCustomField.id] = [...currentCustomField.values];
            }
          } else if (!currentIssue && currentCustomField) {
            dataset.customFields.push({
              id: currentCustomField.id,
              name: currentCustomField.name,
              type: currentCustomField.type,
              description: currentCustomField.description,
              options: currentCustomField.options
            });
            stats.customFields += 1;
          }
          currentCustomField = null;
          break;

        case 'customfieldvalue':
          if (currentCustomField && currentCustomField.currentValueBuffer !== undefined) {
            if (currentCustomField.currentValueBuffer.trim()) {
              currentCustomField.values.push(currentCustomField.currentValueBuffer.trim());
            }
            delete currentCustomField.currentValueBuffer;
          }
          break;

        case 'description':
          if (textTarget) {
            textTarget.object[textTarget.field] = textTarget.buffer.trim();
            textTarget = null;
          }
          break;

        default:
          break;
      }
    });

    parser.on('end', () => {
      if (progressHandler) {
        progressHandler(1);
      }

      const userSet = new Set(dataset.users.map(user => user.username));
      const issuesWithMissingAssignee = dataset.issues
        .filter(issue => issue.assignee && !userSet.has(issue.assignee))
        .map(issue => issue.key)
        .filter(Boolean);

      if (issuesWithMissingAssignee.length) {
        const preview = issuesWithMissingAssignee.slice(0, 5).join(', ');
        warnings.push(
          `Issues referencing missing users: ${preview}${issuesWithMissingAssignee.length > 5 ? '…' : ''}`
        );
      }

      meta.totalBytes = totalBytes;
      meta.entityTotals = { ...stats };

      resolve({ stats, dataset, warnings, meta });
    });

    readStream.pipe(parser);
  });
}
